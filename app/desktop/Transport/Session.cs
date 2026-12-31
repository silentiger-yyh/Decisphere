using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed class Endpoint
    {
        public string Url { get; set; }
        public string Token { get; set; }
        public bool Remote
        {
            get {
                return !String.IsNullOrWhiteSpace(Url);
            }
        }
        public Endpoint()
        {
            Url = "";
            Token = "";
        }

        internal static string DirectoryName
        {
            get {
                var data = Environment.GetEnvironmentVariable("DECISPHERE_DATA");
                return String.IsNullOrWhiteSpace(data)
                           ? Path.Combine(
                                 Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                 "Decisphere")
                           : data;
            }
        }
        private static string FileName
        {
            get {
                return Path.Combine(DirectoryName, "desktop-connection.dpapi");
            }
        }
        private static readonly byte[] entropy = Encoding.UTF8.GetBytes("Decisphere.Desktop.connection.v2");
        public static Endpoint Load()
        {
            if (!File.Exists(FileName))
                return new Endpoint();
            var data =
                ProtectedData.Unprotect(File.ReadAllBytes(FileName), entropy, DataProtectionScope.CurrentUser);
            var row = Json.Parse(Encoding.UTF8.GetString(data));
            return new Endpoint { Url = row.S("url"), Token = row.S("token") };
        }
        public void Store()
        {
            Directory.CreateDirectory(DirectoryName);
            if (!Remote)
            {
                if (File.Exists(FileName))
                    File.Delete(FileName);
                return;
            }
            var data = Encoding.UTF8.GetBytes(Json.Encode(new { url = Url, token = Token }));
            var temp = FileName + "." + Guid.NewGuid().ToString("N") + ".tmp";
            File.WriteAllBytes(temp, ProtectedData.Protect(data, entropy, DataProtectionScope.CurrentUser));
            if (File.Exists(FileName))
                File.Replace(temp, FileName, null);
            else
                File.Move(temp, FileName);
        }
    }

    // JSON is used only on the private transport. The Windows layer has no decision model.
    internal sealed class Session : IDisposable
    {
        private Process service;
        private HttpClient client;
        internal Endpoint Endpoint { get; private set; }
        internal string Space { get; set; }
        internal int Revision { get; set; }
        internal bool Remote
        {
            get {
                return Endpoint.Remote;
            }
        }
        private Session(Endpoint endpoint)
        {
            Endpoint = endpoint;
            Space = "";
        }

        private static Uri Validate(string address)
        {
            Uri uri;
            if (!Uri.TryCreate(address.Trim(), UriKind.Absolute, out uri) || uri.UserInfo != "" ||
                uri.AbsolutePath != "/" || uri.Query != "" || uri.Fragment != "" ||
                (uri.Scheme != "https" &&
                 !(uri.Scheme == "http" && (uri.Host == "127.0.0.1" || uri.Host == "[::1]"))))
                throw new NoticeException("请填写完整的 HTTPS 服务地址。仅回环地址可以使用 HTTP。");
            return new Uri(uri, "/v2/command");
        }

        private async Task<J> Launch()
        {
            var dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "程序");
            var exe = Path.Combine(dir, "node.exe");
            if (!File.Exists(exe) || !File.Exists(Path.Combine(dir, "service.cjs")))
                throw new NoticeException("找不到独立分析服务，请完整解压择境桌面包。");
            service = new Process { StartInfo = new ProcessStartInfo {
                FileName = exe, WorkingDirectory = dir, Arguments = "--no-warnings service.cjs --desktop",
                UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            } };
            foreach (var name in new[] { "NODE_OPTIONS", "NODE_PATH", "DECISPHERE_SERVER_TOKEN",
                                         "DECISPHERE_TEST_TOKEN", "DECISPHERE_TLS_KEY", "DECISPHERE_TLS_CERT" })
                service.StartInfo.EnvironmentVariables.Remove(name);
            service.Start();
            service.BeginErrorReadLine();
            var read = service.StandardOutput.ReadLineAsync();
            if (await Task.WhenAny(read, Task.Delay(60000)) != read)
                throw new NoticeException("本机分析服务尚未就绪，请检查数据目录后重试。");
            var line = await read;
            if (String.IsNullOrWhiteSpace(line))
                throw new NoticeException("本机服务启动失败，请确认解压目录完整。");
            var result = Json.Parse(line);
            if (result.S("error") != "")
                throw new NoticeException(result.S("error"));

            return result;
        }

        public static async Task<Session> Connect(Endpoint endpoint)
        {
            var session = new Session(endpoint);
            try
            {
                var url = endpoint.Url;
                var token = endpoint.Token;
                if (!endpoint.Remote)
                {
                    var launch = await session.Launch();
                    url = launch.S("url");
                    token = launch.S("token");
                }
                var uri = Validate(url);
                if (String.IsNullOrWhiteSpace(token) || token.IndexOfAny(new[] { '\r', '\n' }) >= 0)
                    throw new NoticeException("请填写服务端访问令牌。");
                var handler =
                    new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false, UseProxy = false };
                session.client =
                    new HttpClient(handler) { BaseAddress = uri, Timeout = TimeSpan.FromMinutes(8) };
                session.client.DefaultRequestHeaders.Authorization =
                    new AuthenticationHeaderValue("Bearer", token.Trim());
                var hi = await session.Request("hello", "", 0, new {}, 12000);
                if (hi.Obj("data").S("product") != "Decisphere" || hi.Obj("data").N("protocol") != 2)
                    throw new NoticeException("服务协议不匹配，需要择境 2.x 后端。");
                Version serviceVersion;
                if (!Version.TryParse(hi.Obj("data").S("version"), out serviceVersion) ||
                    serviceVersion < new Version(2, 1))
                    throw new NoticeException(
                        "全库发现需要择境 2.1 或更新的分析服务。请升级后端，或切回本机服务。");
                return session;
            }
            catch
            {
                session.Dispose();
                throw;
            }
        }

        public async Task<J> Request(string op, string space, int rev, object args, int timeout = 0)
        {
            var raw = await Task.Run(
                () => Json.Encode(new { op = op, space = space, rev = rev, args = args ?? new {} }));
            using (var cancel = new CancellationTokenSource()) using (
                var message = new HttpRequestMessage(HttpMethod.Post, client.BaseAddress))
            {
                if (timeout > 0)
                    cancel.CancelAfter(timeout);
                if (op == "import")
                    message.Headers.Add("X-Payload", "backup");
                message.Content = new StringContent(raw, Encoding.UTF8, "application/json");
                using (var response = await client.SendAsync(message, cancel.Token))
                {
                    var payload = await response.Content.ReadAsStringAsync();
                    var result = await Task.Run(() => Json.Parse(payload));
                    if (!response.IsSuccessStatusCode || !result.B("ok"))
                        throw new NoticeException(result.S("error") == "" ? "分析服务没有完成请求。"
                                                                          : result.S("error"));
                    return result;
                }
            }
        }
        public async Task<J> Read(string op, object args = null)
        {
            var reply = await Request(op, Space, Revision, args);
            return reply.Obj("data");
        }
        public async Task<J> Apply(string op, object args = null)
        {
            var reply = await Request(op, Space, Revision, args);
            Space = reply.S("space");
            Revision = reply.N("rev");
            return reply.Obj("data");
        }
        public void Dispose()
        {
            if (client != null)
            {
                client.Dispose();
                client = null;
            }
            if (service != null)
            {
                try
                {
                    service.StandardInput.Close();
                    service.WaitForExit(4500);
                }
                catch (InvalidOperationException)
                {
                }
                finally
                {
                    service.Dispose();
                    service = null;
                }
            }
        }
    }
}
