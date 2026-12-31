using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Windows.Automation;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Threading.Tasks;
using System.Windows.Threading;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task Snapshot(string name, FrameworkElement element = null)
        {
            var target = element ?? shell;
            await Dispatcher.InvokeAsync(() => target.UpdateLayout(), DispatcherPriority.ApplicationIdle);
            await Task.Delay(100);
            target.UpdateLayout();
            var format =
                new RenderTargetBitmap((int)Math.Ceiling(target.ActualWidth),
                                       (int)Math.Ceiling(target.ActualHeight), 96, 96, PixelFormats.Pbgra32);
            format.Render(target);
            var output = new PngBitmapEncoder();
            output.Frames.Add(BitmapFrame.Create(format));
            using (var stream = File.Create(Path.Combine(Program.CheckDir, name + ".png"))) output.Save(stream);
            File.AppendAllText(Path.Combine(Program.CheckDir, "result.txt"), name + Environment.NewLine);
        }
        private Action<Window> exercise;
        private static IEnumerable<T> Elements<T>(DependencyObject parent)
            where T : DependencyObject
        {
            for (int i = 0; i < VisualTreeHelper.GetChildrenCount(parent); i++)
            {
                var child = VisualTreeHelper.GetChild(parent, i);
                if (child is T)
                    yield return (T)child;
                foreach (var part in Elements<T>(child))
                    yield return part;
            }
        }
        private static T FieldNamed<T>(Window win, string name)
            where T : FrameworkElement
        {
            return Elements<T>(win).First(c => AutomationProperties.GetName(c) == name);
        }
        private static void AssertCheck(bool pass, string message)
        {
            if (!pass)
                throw new InvalidOperationException(message);
        }
        private async Task CheckDialog(Window win)
        {
            if (exercise != null)
            {
                var run = exercise;
                exercise = null;
                await Dispatcher.InvokeAsync(() => win.UpdateLayout(), DispatcherPriority.ApplicationIdle);
                run(win);
                Elements<Button>(win)
                    .Single(x => x.IsDefault)
                    .RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                return;
            }
            await Snapshot("dialog-" + win.Title, (FrameworkElement)win.Content);
            win.Close();
        }
        private async Task SelectGraphView(string value, string name)
        {
            var picker = Elements<ComboBox>(this).Single(c => c.Items.Contains("全局对照"));
            picker.SelectedItem = value;
            for (int n = 0; n < 150; n++)
            {
                await Task.Delay(35);
                var replaced = Elements<ComboBox>(this).FirstOrDefault(c => c.Items.Contains("全局对照"));
                if (replaced != null && replaced != picker && replaced.Text == value)
                {
                    await Snapshot(name);
                    return;
                }
            }
            throw new InvalidOperationException("实际切换三维图视角失败。");
        }
        private async Task WaitForDiscovery()
        {
            for (int i = 0; i < 800; i++)
            {
                var scene = (await session.Read("pulse")).Obj("discovery");
                if (scene.B("ready"))
                    return;
                if (scene.S("error") != "")
                    throw new InvalidOperationException(scene.S("error"));
                await Task.Delay(130);
            }
            throw new InvalidOperationException("全库分析未按时完成");
        }
        private async Task VerifyShowcase()
        {
            await WaitForDiscovery();
            await Explore("全库发现");
            var scene = await session.Read("discovery");
            AssertCheck(!session.Remote && scene.N("active") == 10000 &&
                            scene.Obj("totals").N("delivered") == 0,
                        "独立案例初始化异常");
            var original = session.Space;
            await session.Apply("discoveryExample", new { reuse = true });
            AssertCheck(session.Space == original, "重复打开案例创建了额外数据");
            await Snapshot("showcase");
            Application.Current.Shutdown(0);
        }
        private async Task Verify()
        {
            await WaitForDiscovery();
            await Navigate("board");
            await Snapshot("board");
            var home = await session.Read("overview");
            await Detail(home.S("heroId"));
            await Source(home.S("support"));
            await Collect();
            await SpaceDialog();
            await ConnectionDialog();
            await Navigate("family");
            await Snapshot("family");
            await Navigate("compare");
            await Snapshot("compare");
            await Navigate("library");
            await Snapshot("library");
            await Navigate("history");
            await Snapshot("history");
            await ViewVersion(session.Revision);
            await Detail(home.S("heroId"), null, session.Revision);
            await Source(home.S("support"), session.Revision);
            await Explore("总览");
            await Snapshot("insights");
            await Explore("全库发现");
            await Snapshot("discovery");
            await Explore("三维关系");
            await Snapshot("graph");
            await SelectGraphView("全局对照", "global");
            await SelectGraphView("地理位置", "geo");
            await SelectGraphView("指标空间", "axes");
            await SelectGraphView("时间演变", "events");
            await Explore("指标");
            await Snapshot("discover");
            await Explore("对象");
            await Snapshot("objects");
            var plan = (await session.Read("experiment")).Rows("plans").First().S("id");
            await TraceObject(plan);
            await TraceObject(plan, "历史引用");
            await TraceObject(plan, "条件推演");
            await Navigate("settings");
            await Snapshot("settings");
            await AddModel(await session.Read("models"));
            Width = 1040;
            Height = 670;
            await Navigate("board");
            await Snapshot("board-small");
            await Explore("三维关系");
            await Snapshot("graph-small");
            await session.Apply("create", new { city = "武汉市", title = "零预设试验" });
            ClearNavigation();
            await Navigate("board");
            await Snapshot("empty-small");
            Width = 1400;
            Height = 900;
            await Snapshot("empty");
            var localId = session.Space;
            exercise = win =>
            {
                Elements<TextBox>(win).Single(t => t.AcceptsReturn).Text =
                    "青鸟湾 5 栋 1001，等电梯 45 秒。\n南风里 3 栋 705，等电梯 19 秒。";
                Elements<CheckBox>(win)
                    .Single(t => t.Content is TextBlock && ((TextBlock)t.Content).Text == "每行单独入库")
                    .IsChecked = true;
            };
            await Collect();
            var trial = await session.Read("overview");
            AssertCheck(trial.S("heroScore") == "100" && trial.Rows("rows").Count() == 2,
                        "窗口输入后未形成可比较的试算。");
            await Snapshot("zero");
            await Review();
            await Detail(trial.S("heroId"));
            var api = Environment.GetEnvironmentVariable("DECISPHERE_TEST_URL");
            if (!String.IsNullOrEmpty(api))
            {
                var key = Environment.GetEnvironmentVariable("DECISPHERE_TEST_TOKEN");
                exercise = win =>
                {
                    FieldNamed<ComboBox>(win, "后端位置").SelectedIndex = 1;
                    FieldNamed<TextBox>(win, "服务地址").Text = api;
                    FieldNamed<PasswordBox>(win, "访问令牌").Password = key;
                };
                await ConnectionDialog();
                var saved = Endpoint.Load();
                AssertCheck(session.Remote && session.Space != localId && saved.Url == api &&
                                saved.Token == key,
                            "远程连接未保存。");
                AssertCheck(!File.Exists(Path.Combine(Endpoint.DirectoryName, "backend.lock")),
                            "切换远程后本机分析仍在运行。");
                await Snapshot("remote");
                try
                {
                    await SwitchTo(new Endpoint { Url = api, Token = "wrong-test-token" }, true);
                    throw new InvalidOperationException("接受了错误令牌。");
                }
                catch (NoticeException)
                {
                    AssertCheck(session.Remote && Endpoint.Load().Token == key,
                                "失败的切换替换了已验证的连接。");
                }
                exercise = win => FieldNamed<ComboBox>(win, "后端位置").SelectedIndex = 0;
                await ConnectionDialog();
                AssertCheck(!session.Remote && !Endpoint.Load().Remote && session.Space == localId &&
                                (await session.Read("overview")).S("heroScore") == "100",
                            "切换本机后空间没有恢复。");
            }
            await CreateExample("corpus");
            for (int i = 0; i < 300; i++)
            {
                var status = (await session.Read("pulse")).Obj("memory");
                if (!status.B("running") && status.N("pending") == 0)
                    break;
                await Task.Delay(150);
            }
            await Navigate("board");
            await Snapshot("corpus");
            await Explore("总览");
            await Snapshot("corpus-model");
            await WaitForDiscovery();
            await Explore("全库发现");
            await Snapshot("corpus-discovery");
            await Research();
            await Explore("三维关系");
            await Snapshot("corpus-graph");
            await SelectGraphView("全局对照", "corpus-global");
            await Navigate("compare");
            await Snapshot("corpus-compare");
            await Navigate("family");
            await Metric(null, true);
            await Navigate("settings");
            await ReviewBatch(await session.Read("models"), "unread");
            await RemoveSpace();
            if (Environment.GetEnvironmentVariable("DECISPHERE_TEST_LARGE") == "1")
            {
                await ExampleDiscovery();
                await WaitForDiscovery();
                await Explore("全库发现");
                await Snapshot("whole");
                var data = await session.Read("discovery");
                AssertCheck(data.N("active") == 10000 && data.Obj("stats").S("pairs") == "49955010",
                            "万条资料扫描不完整");
                AssertCheck(data.Rows("rows").First().S("type") == "时间相交", "未找到时段重叠");
                await ScopeDetails(data);
                var a = data.Rows("rows").First().Rows("anchors").First();
                await Source(a.S("doc"), 0, a.S("quote"), a.N("start"));
                await SourceRelations(a.S("doc"));
                await Delivery(a.S("doc"), 0);
                await Research();
                Width = 1040;
                Height = 675;
                await Snapshot("whole-small");
                Width = 1400;
                Height = 900;
                await ShowGroup("高频主题");
                await Snapshot("threads");
                await ShowGroup("条件错开");
                await Snapshot("separate");
                var group = (await session.Read("discovery", new { kind = "高频主题" })).Rows("rows").First();
                AssertCheck(group.N("members") >= 300, "主题段落不完整");
                await ThreadList(group.S("topic"));
            }
            Application.Current.Shutdown(0);
        }
    }
}
