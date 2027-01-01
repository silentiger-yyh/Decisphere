using System;
using System.IO;
using System.Net;
using System.Reflection;
using System.Windows;
using System.Windows.Markup;
using System.Threading;
using System.Text;

[assembly:AssemblyTitle("择境 Decisphere")]
[assembly:AssemblyProduct("择境 · 长期决策工作台")]
[assembly:AssemblyVersion("2.2.0.0")]
[assembly:AssemblyFileVersion("2.2.0.0")]

namespace Decisphere
{
    internal static class Program
    {
        internal static string CheckDir;
        internal static bool Showcase;
        internal static bool Verifying
        {
            get {
                return !String.IsNullOrEmpty(CheckDir);
            }
        }
        internal static ResourceDictionary Resources(string key)
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(key)) return (
                ResourceDictionary)XamlReader.Load(stream);
        }

        [STAThread]
        public static int Main(string[] args)
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.SystemDefault;
            CheckDir = Environment.GetEnvironmentVariable("DECISPHERE_SMOKE");
            if (Verifying)
            {
                var sandbox = Environment.GetEnvironmentVariable("DECISPHERE_DATA");
                if (String.IsNullOrWhiteSpace(sandbox) || !Directory.Exists(sandbox) ||
                    !Path.GetFileName(sandbox).StartsWith("wpf-", StringComparison.OrdinalIgnoreCase) ||
                    Directory.GetFileSystemEntries(sandbox).Length != 0)
                    return 3;
            }
            Showcase = Array.IndexOf(args, "--demo") >= 0 ||
                       Path.GetFileName(Assembly.GetExecutingAssembly().Location) == "体验万条案例.exe";
            if (Showcase && !Verifying)
                Environment.SetEnvironmentVariable(
                    "DECISPHERE_DATA",
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                                 "Decisphere-Demo-2.2"));
            bool first;
            using (var mutex = new Mutex(true,
                                         Verifying  ? "Local\\Decisphere.Test." + Guid.NewGuid()
                                         : Showcase ? "Local\\Decisphere.Native.Demo21"
                                                    : "Local\\Decisphere.Native.Desktop",
                                         out first))
            {
                if (!first)
                {
                    MessageBox.Show(Showcase ? "万条体验窗口已打开，可在任务栏切换。"
                                             : "已有择境桌面正在使用个人资料。请先关闭原窗口，或打开同目录下" +
                                                   "的「体验万条案例.exe」独立体验新版。",
                                    "择境 2.2");
                    return 1;
                }
                try
                {
                    var app = new Application();
                    app.Resources.MergedDictionaries.Add(Resources("Controls.xaml"));
                    app.Resources.MergedDictionaries.Add(Resources("Artwork.xaml"));
                    app.ShutdownMode = ShutdownMode.OnMainWindowClose;
                    app.DispatcherUnhandledException += delegate(
                        object sender, System.Windows.Threading.DispatcherUnhandledExceptionEventArgs e)
                    {
                        e.Handled = true;
                        Fail(e.Exception);
                        if (Verifying)
                            app.Shutdown(2);
                    };
                    var window = new Shell();
                    return app.Run(window);
                }
                catch (Exception e)
                {
                    Fail(e);
                    return 2;
                }
            }
        }
        internal static void Fail(Exception e)
        {
            if (Verifying)
                File.AppendAllText(Path.Combine(CheckDir, "error.txt"), e.ToString() + Environment.NewLine,
                                   Encoding.UTF8);
            else
                MessageBox.Show("界面未能完成操作。请保留输入并重新打开择境。\n" + e.GetType().Name, "择境",
                                MessageBoxButton.OK, MessageBoxImage.Warning);
        }
    }
}
