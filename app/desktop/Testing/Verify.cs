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
using J = System.Collections.Generic.Dictionary<string, object>;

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
        private Func<Window, Task> inspectWindow;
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
            if (inspectWindow != null)
            {
                var inspect = inspectWindow;
                inspectWindow = null;
                await Dispatcher.InvokeAsync(() => win.UpdateLayout(), DispatcherPriority.ApplicationIdle);
                await inspect(win);
                win.Close();
                return;
            }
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
        private async Task FollowGraph(string label, string view)
        {
            var picker = Elements<ComboBox>(this).Single(c => c.Items.Contains("全局对照"));
            Elements<Button>(this)
                .First(b => AutomationProperties.GetName(b) == label)
                .RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            for (int n = 0; n < 150; n++)
            {
                await Task.Delay(35);
                var next = Elements<ComboBox>(this).FirstOrDefault(c => c.Items.Contains("全局对照"));
                if (next != null && picker != next && next.Text == view)
                    return;
            }
            throw new InvalidOperationException("未能从节点跳到 " + view);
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
        private static void VerifyPrivateExport()
        {
            // The test runner supplies a new, empty, non-repository data folder.
            var dir = Path.Combine(Endpoint.DirectoryName, "virtual-export-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            var export = Path.Combine(dir, "sample.txt");
            Endpoint.SavePrivateBytes(export, new byte[] { 1 });
            Endpoint.SavePrivateBytes(export, new byte[] { 2 });
            if (!File.ReadAllBytes(export).SequenceEqual(new byte[] { 2 }))
                throw new Exception("虚构导出替换失败");
            File.WriteAllText(Path.Combine(dir, ".git"), "gitdir: synthetic");
            bool blocked = false;
            try
            {
                Endpoint.SavePrivateBytes(export, new byte[] { 3 });
            }
            catch (NoticeException)
            {
                blocked = true;
            }
            if (!blocked || !File.ReadAllBytes(export).SequenceEqual(new byte[] { 2 }))
                throw new Exception("文件保存未能保护工作区");
        }
        private async Task VerifyTrial(Window win)
        {
            var field = Elements<TextBox>(win).Single(t => !t.IsReadOnly);
            var run = FieldNamed<Button>(win, "只读试算");
            foreach (var value in new[] { "355", "385.96", "385.97", "400", "406" })
            {
                field.Text = value;
                run.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
                var expected = value == "406"                        ? "触发硬门槛"
                               : value == "355" || value == "385.96" ? "下界领先 · 松引台"
                                                                     : "下界领先 · 竹笛湾";
                var near = value == "385.96" || value == "385.97";
                bool shown = false;
                for (int i = 0; i < 80 && !shown; i++)
                {
                    await Task.Delay(50);
                    shown = Elements<TextBlock>(win).Any(t => t.Text.Contains("未保存") &&
                                                              t.Text.Contains(expected) &&
                                                              (!near || t.Text.Contains("按未舍入分数排序")));
                }
                AssertCheck(shown, "只读试算未按假设显示比较结果");
                await Snapshot("trial-" + value, (FrameworkElement)win.Content);
            }
        }
        private async Task VerifyMeasurement(J m)
        {
            var before = await session.Read("overview", new { mode = "核实" });
            var first = before.S("heroId");
            var other = before.Rows("rows").First(r => r.S("name").Contains("栖砚庭")).S("id");
            var key = m.S("key");
            AssertCheck(m.S("weight") == "" && m.S("ideal") == "", "提议不应代填家庭偏好");
            exercise = win =>
            {
                FieldNamed<TextBox>(win, "相对权重").Text = "11.111";
                FieldNamed<TextBox>(win, "满分读数").Text = "0";
                FieldNamed<TextBox>(win, "零分读数").Text = "20";
            };
            await Metric(m, false);
            var basis = await session.Read("detail", new { id = first, mode = "核实" });
            var suggested = basis.Rows("cells").Single(row => row.S("key") == key);
            AssertCheck(suggested.N("total") == 0 && suggested.Rows("inspiration").Count() == 3 &&
                            suggested.S("points").Contains("–"),
                        "无实测时应只有提议来由和区间");
            foreach (var id in new[] { first, other })
            {
                exercise = win =>
                {
                    FieldNamed<TextBox>(win, "读数（分钟）").Text = id == first ? "20" : "0";
                    FieldNamed<TextBox>(win, "测量条件和依据").Text =
                        "虚构回归，同一时段入口至家门的无台阶绕行增时。";
                    Elements<CheckBox>(win).Single().IsChecked = true;
                };
                await Measure(key, id);
            }
            var after = await session.Read("overview", new { mode = "核实" });
            AssertCheck(after.S("heroId") == other && other != first, "实测没有改变合成案例的排序");
            await WaitForDiscovery();
            await Navigate("board");
            await Snapshot("after-measurements");
            var measured = (await session.Read("detail", new { id = first, mode = "核实" }))
                               .Rows("cells")
                               .Single(row => row.S("key") == key);
            AssertCheck(measured.S("points") == "0", "实测贡献有误");
            await session.Apply("validity",
                                new { id = measured.Rows("references").Single().S("doc"), active = false });
            var removed = (await session.Read("detail", new { id = first, mode = "核实" }))
                              .Rows("cells")
                              .Single(row => row.S("key") == key);
            AssertCheck(removed.S("points").Contains("–"), "作废实测后未回到区间");
            File.AppendAllText(Path.Combine(Program.CheckDir, "result.txt"),
                               "measurement-withdrawn" + Environment.NewLine);
        }
        private async Task Verify()
        {
            VerifyPrivateExport();
            await WaitForDiscovery();
            await Navigate("board");
            await Snapshot("board");
            var home = await session.Read("overview");
            await BlindSpots();
            await CoverageBreakdown(await session.Read("blindSpots"));
            await CheckList();
            await Verification(home.Rows("todo").First());
            int revBeforeTrial = session.Revision;
            inspectWindow = VerifyTrial;
            await Verification(home.Rows("todo").First());
            AssertCheck(session.Revision == revBeforeTrial, "只读试算改写了版本");
            await Measure(home.Rows("todo").First().S("key"), home.Rows("todo").First().S("id"));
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
            await Remember();
            exercise = win =>
            {
                Elements<TextBox>(win).Single(t => t.AcceptsReturn && !t.IsReadOnly).Text =
                    "虚构测试，先核对争议费用，再决定是否继续比较。";
            };
            await Remember();
            var remembered = await session.Read("history", new { onlyJudgments = true });
            AssertCheck(remembered.N("total") == 1, "家庭判断未进入时间线");
            await ViewVersion(session.Revision);
            await Detail(home.S("heroId"), null, session.Revision);
            await Source(home.S("support"), session.Revision);
            await Explore("总览");
            await Snapshot("insights");
            await Explore("全库发现");
            await Snapshot("discovery");
            await Explore("假设验证");
            await Snapshot("hypotheses");
            await Explore("三维关系");
            await Snapshot("graph");
            await FollowGraph("地图", "地理位置");
            await FollowGraph("返回上一视角", "认知关联");
            await FollowGraph("时间", "时间演变");
            await FollowGraph("返回上一视角", "认知关联");
            await Snapshot("graph-return");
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
            var firstCheck = home.Rows("todo").First();
            var paused = await session.Read("entityView", new { id = firstCheck.S("id") });
            paused["status"] = "暂放";
            paused["pauseReason"] = "虚构费用口径尚未核实";
            await session.Apply("entity", paused);
            await Entity(firstCheck.S("id"));
            var conflicting = firstCheck.Rows("evidence").First(t => t.S("title").Contains("费用口径"));
            await session.Apply("validity", new { id = conflicting.S("doc"), active = false });
            var changed = await session.Read("overview");
            AssertCheck(changed.Rows("reconsider").Any(), "解除暂放原因后缺少复看入口");
            await ReviewPaused(changed);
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
                AssertCheck(data.Rows("rows").First().Obj("study").Obj("candidate").Obj("metric").S("unit") ==
                                "分钟",
                            "关联未提出可测指标");
                await Study(data.Rows("rows").First());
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
                await VerifyMeasurement(data.Rows("rows").First().Obj("study").Obj("candidate").Obj("metric"));
            }
            Application.Current.Shutdown(0);
        }
    }
}
