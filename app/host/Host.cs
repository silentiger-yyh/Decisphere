using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Reflection;
using System.Collections.Generic;

[assembly:AssemblyTitle("择境 · 独立分析服务")]
[assembly:AssemblyVersion("2.2.0.0")]

namespace Decisphere.Host
{
    internal static class Entry
    {
        private static string ReadSecret()
        {
            var key = Environment.GetEnvironmentVariable("DECISPHERE_SERVER_TOKEN");
            if (!String.IsNullOrEmpty(key))
                return key;
            if (Console.IsInputRedirected)
                throw new InvalidOperationException("非交互模式需要提供 DECISPHERE_SERVER_TOKEN。");
            Console.Write("输入已保存的访问令牌，至少 32 位，输入时隐藏   ");
            var value = new StringBuilder();
            while (true)
            {
                var input = Console.ReadKey(true);
                if (input.Key == ConsoleKey.Enter)
                    break;
                if (input.Key == ConsoleKey.Escape)
                    throw new OperationCanceledException();
                if (input.Key == ConsoleKey.Backspace)
                {
                    if (value.Length != 0)
                        value.Length--;
                    continue;
                }
                if (!Char.IsControl(input.KeyChar))
                    value.Append(input.KeyChar);
            }
            Console.WriteLine();
            return value.ToString();
        }
        private static void Help()
        {
            Console.WriteLine("择境 2.2  独立分析服务   Windows x64");
            Console.WriteLine("启动后端.exe  [--listen 127.0.0.1]  [--port 18420]  [--data 目录]");
            Console.WriteLine("其他设备连接时请指定  --listen 绑定地址 --cert 证书链.pem --key 私钥.pem");
            Console.WriteLine("令牌可在启动时输入或由进程环境 DECISPHERE_SERVER_TOKEN 提供。");
            Console.WriteLine("默认保存到 %LOCALAPPDATA%\\DecisphereServer。按 Ctrl + C 停止。");
        }
        private static int Run(string[] args)
        {
            if (Array.IndexOf(args, "--help") >= 0)
            {
                Help();
                return 0;
            }
            var names = new Dictionary<string, string> { { "--listen", "DECISPHERE_BIND" },
                                                         { "--port", "DECISPHERE_PORT" },
                                                         { "--data", "DECISPHERE_DATA" },
                                                         { "--cert", "DECISPHERE_TLS_CERT" },
                                                         { "--key", "DECISPHERE_TLS_KEY" } };
            var dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "程序");
            var exe = Path.Combine(dir, "node.exe");
            if (!File.Exists(exe) || !File.Exists(Path.Combine(dir, "service.cjs")))
                throw new InvalidOperationException("请先完整解压后端程序。");
            var start = new ProcessStartInfo(
                exe, "--no-warnings service.cjs --serve") { UseShellExecute = false, WorkingDirectory = dir };
            var env = start.EnvironmentVariables;
            env.Remove("NODE_OPTIONS");
            env.Remove("NODE_PATH");
            env.Remove("DECISPHERE_SMOKE");
            for (int i = 0; i < args.Length; i++)
            {
                var option = args[i];
                if (option == "--exit-with-input")
                {
                    start.Arguments += " --exit-with-input";
                    continue;
                }
                if (!names.ContainsKey(option) || ++i >= args.Length)
                    throw new InvalidOperationException("参数无效。使用 --help 查看说明。");
                var v = args[i];
                if (option == "--data" || option == "--cert" || option == "--key")
                    v = Path.GetFullPath(v);
                env[names[option]] = v;
            }
            foreach (var key in new[] { "DECISPHERE_TLS_CERT", "DECISPHERE_TLS_KEY", "DECISPHERE_DATA" })
                if (!String.IsNullOrWhiteSpace(env[key]))
                    env[key] = Path.GetFullPath(env[key]);
            if (!Console.IsOutputRedirected)
                Help();
            env["DECISPHERE_SERVER_TOKEN"] = ReadSecret();
            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
            {
                e.Cancel = true;
            };
            using (var process = Process.Start(start))
            {
                env.Remove("DECISPHERE_SERVER_TOKEN");
                process.WaitForExit();
                return process.ExitCode;
            }
        }
        public static int Main(string[] args)
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            try
            {
                return Run(args);
            }
            catch (OperationCanceledException)
            {
                return 1;
            }
            catch (InvalidOperationException e)
            {
                Console.Error.WriteLine(e.Message);
                return 1;
            }
            catch (Exception)
            {
                Console.Error.WriteLine("无法启动服务，请检查程序路径和文件权限。");
                return 1;
            }
        }
    }
}
