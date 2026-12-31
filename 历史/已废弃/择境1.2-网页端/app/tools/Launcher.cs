using System;
using System.IO;
using System.Text;
using System.Net;
using System.Net.Sockets;
using System.Diagnostics;
using System.Windows.Forms;
using System.Threading;
using System.Reflection;

[assembly: AssemblyTitle("择境 Decisphere")]
[assembly: AssemblyProduct("择境 · 购房决策空间")]
[assembly: AssemblyVersion("1.2.0.0")]

internal static class DecisphereLauncher {
    const int DefaultPort = 17382;
    private static string Address(int port) {return "http://127.0.0.1:" + port;}
    private static string Read(string addr, int timeout) {
        var req=(HttpWebRequest)WebRequest.Create(addr);
        req.AllowAutoRedirect=false;
        req.Proxy=null;req.KeepAlive=false;
        req.Timeout=timeout;
        req.ReadWriteTimeout=timeout;
        using(var res=(HttpWebResponse)req.GetResponse())
        using(var stream=res.GetResponseStream())
        using(var text=new StreamReader(stream, Encoding.UTF8)){
            var buf=new char[8192];
            return new String(buf,0,text.ReadBlock(buf,0,buf.Length));
        }
    }
    private static bool Live(int port){
        try{return Read(Address(port)+"/health",1000).Contains("\"app\":\"Decisphere\"");}catch{return false;}
    }
    private static int TestPort(){
        var listener=new TcpListener(IPAddress.Loopback,0);
        listener.Start();
        int n=((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return n;
    }
    [STAThread]
    static int Main(string[] args){
        bool check=Array.IndexOf(args,"--check")>=0;
        bool serve=Array.IndexOf(args,"--serve")>=0;
        try{
            string root=AppDomain.CurrentDomain.BaseDirectory;
            string runtime=Path.Combine(root,"程序");
            if(!Directory.Exists(runtime)) runtime=Path.Combine(root,"发布包","择境","程序");
            string exe=Path.Combine(runtime,"node.exe");
            if(!File.Exists(exe)||!File.Exists(Path.Combine(runtime,"main.cjs"))||!File.Exists(Path.Combine(runtime,"public","index.html"))){
                throw new FileNotFoundException("没有找到完整程序。请将压缩包中的整个“择境”文件夹解压，再打开启动程序。");
            }
            int port=check?TestPort():DefaultPort;
            if(serve && Environment.GetEnvironmentVariable("DECISPHERE_PORT")!=null)port=Int32.Parse(Environment.GetEnvironmentVariable("DECISPHERE_PORT"));
            string baseUrl=Address(port);
            string storage=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Decisphere");
            if(check)storage=Path.Combine(Path.GetTempPath(),"Decisphere-check-"+Guid.NewGuid().ToString("N"));
            else if(serve&&!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("DECISPHERE_DATA")))storage=Path.GetFullPath(Environment.GetEnvironmentVariable("DECISPHERE_DATA"));
            Directory.CreateDirectory(storage);
            Process child=null;
            if(!Live(port)){
                var psi=new ProcessStartInfo(exe,"--disable-warning=ExperimentalWarning main.cjs");
                psi.WorkingDirectory=runtime;
                psi.CreateNoWindow=true;
                psi.UseShellExecute=false;
                psi.EnvironmentVariables["DECISPHERE_PORT"]=port.ToString();
                psi.EnvironmentVariables["DECISPHERE_DATA"]=storage;
                psi.EnvironmentVariables.Remove("NODE_OPTIONS");
                psi.EnvironmentVariables.Remove("NODE_PATH");
                child=Process.Start(psi);
                if(serve){child.WaitForExit();return child.ExitCode;}
                for(int j=0;j<80;j++){
                    if(Live(port))break;
                    if(child.HasExited)break;
                    Thread.Sleep(100);
                }
            }
            if(!Live(port))throw new InvalidOperationException("本机服务未能启动。请检查 127.0.0.1:"+port+" 是否被其他程序使用，以及数据目录是否可写。\r\n"+storage);
            if(check){
                bool loaded=Read(baseUrl+"/",3000).Contains("Decisphere")&&Read(baseUrl+"/app.js",3000).Length>100;
                var req=(HttpWebRequest)WebRequest.Create(baseUrl+"/api/quit");
                req.Proxy=null;req.KeepAlive=false;
                req.Method="POST";
                req.Headers["X-Decisphere"]="1";
                req.Headers["Origin"]=baseUrl;
                req.ContentLength=0;
                using(var res=req.GetResponse())using(var reader=new StreamReader(res.GetResponseStream())){reader.ReadToEnd();}
                if(child!=null&&!child.WaitForExit(6000))return 3;
                if(!loaded)return 4;
                return 0;
            }
            if(serve){if(child!=null)child.WaitForExit();return 0;}
            Process.Start(new ProcessStartInfo(baseUrl+"/"){UseShellExecute=true});
            return 0;
        }catch(Exception ex){
            if(!check&&!serve)MessageBox.Show(ex.Message,"择境 · 启动提示",MessageBoxButtons.OK,MessageBoxIcon.Information);
            if(check||serve)Console.Error.WriteLine(ex.Message);
            return 1;
        }
    }
}
