using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shell;
using System.Windows.Threading;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell : Window
    {
        private Session session;
        private string section = "board", mode = "自动", focus = "", exploreTab = "总览";
        private int pageOffset, navRequest;
        private J context = new J(), pulse = new J(), filters = new J();
        private Grid shell;
        private ContentControl content;
        private ScrollViewer scroll;
        private TextBlock connection, pageTitle, subtitle;
        private readonly Dictionary<string, Button> navButtons = new Dictionary<string, Button>();
        private readonly DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3) };
        private bool polling, busy, closing;
        private int modalDepth;
        private readonly Dictionary<string, string> titles =
            new Dictionary<string, string> { { "board", "决策台" },       { "mind", "认知探索" },
                                             { "compare", "对比推演" },   { "library", "资料库" },
                                             { "family", "家庭需求" },    { "history", "历史版本" },
                                             { "settings", "模型与设置" } };

        internal Shell()
        {
            Title = Program.Showcase ? "择境 2.2 · 万条案例 · 独立体验" : "择境 · Decisphere 2.2";
            FontFamily = new FontFamily("Microsoft YaHei UI");
            FontSize = 14;
            Background = Ink(Paper);
            base.Icon = (ImageSource)FindResource("Brand");
            UseLayoutRounding = true;
            SnapsToDevicePixels = true;
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Display);
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.CanResize;
            WindowChrome.SetWindowChrome(
                this, new WindowChrome { CaptionHeight = 0, ResizeBorderThickness = new Thickness(6),
                                         GlassFrameThickness = new Thickness(0),
                                         CornerRadius = new CornerRadius(0), UseAeroCaptionButtons = false });
            var screen = SystemParameters.WorkArea;
            Width = Math.Min(1440, screen.Width * .94);
            Height = Math.Min(932, screen.Height * .94);
            MinWidth = Math.Min(995, screen.Width);
            MinHeight = Math.Min(620, screen.Height);
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            if (Program.Verifying)
            {
                WindowStartupLocation = WindowStartupLocation.Manual;
                Left = -18000;
                Top = -18000;
                Width = 1400;
                Height = 900;
                ShowInTaskbar = false;
            }
            StateChanged += delegate
            {
                if (shell != null)
                    shell.Margin = WindowState == WindowState.Maximized ? new Thickness(7) : new Thickness(0);
            };
            KeyDown += async (o, e) =>
            {
                try
                {
                    if (e.Key == Key.F5)
                    {
                        e.Handled = true;
                        await Navigate(section);
                    }
                    if (Keyboard.Modifiers == ModifierKeys.Control && session != null)
                    {
                        if (e.Key == Key.N)
                        {
                            e.Handled = true;
                            await Collect();
                        }
                        if (e.Key == Key.F || e.Key == Key.K)
                        {
                            e.Handled = true;
                            await Navigate("library");
                        }
                    }
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            Closing += delegate
            {
                closing = true;
                timer.Stop();
            };
            Closed += delegate
            {
                if (session != null)
                    session.Dispose();
            };
            timer.Tick += async (o, e) => await Poll();
            Loaded += async (o, e) => await Start();
            PresentLaunch("正在连接分析服务…");
        }
        private static Image Art(string key, double width, double height)
        {
            return new Image { Source = (ImageSource)Application.Current.FindResource(key), Width = width,
                               Height = height, Stretch = Stretch.Uniform };
        }
        private async Task Start()
        {
            try
            {
                await SwitchTo(Program.Showcase ? new Endpoint() : Endpoint.Load(), false);
                if (Program.Showcase)
                {
                    timer.Stop();
                    await session.Apply("discoveryExample", new { reuse = true });
                    ClearNavigation();
                    await Explore("全库发现");
                }
                if (Program.Verifying)
                {
                    if (Program.Showcase)
                        await VerifyShowcase();
                    else
                        await Verify();
                }
                else
                    timer.Start();
            }
            catch (Exception e)
            {
                if (Program.Verifying)
                {
                    Program.Fail(e);
                    Application.Current.Shutdown(2);
                }
                else
                    PresentLaunch(Friendly(e), true);
            }
        }
        private async Task SwitchTo(Endpoint ep, bool remember)
        {
            if (session != null && !session.Remote && !ep.Remote)
            {
                try
                {
                    await session.Request("hello", "", 0, new {}, 7000);
                }
                catch
                {
                    session.Dispose();
                    session = null;
                }
                if (session != null)
                {
                    await Navigate("board");
                    return;
                }
            }
            var next = await Session.Connect(ep);
            try
            {
                var initial = await next.Apply("open");
                if (remember)
                    ep.Store();
                var before = session;
                session = next;
                context = initial;
                if (before != null)
                    before.Dispose();
                ClearNavigation();
                await Navigate("board", false, initial);
                if (!Program.Verifying)
                    timer.Start();
            }
            catch
            {
                if (session != next)
                    next.Dispose();
                throw;
            }
        }
        private void ClearNavigation()
        {
            filters = new J();
            mode = "自动";
            focus = "";
            pageOffset = 0;
            exploreTab = "总览";
            discoveryKind = "全部";
            discoveryQuestion = "";
            objectQuery = "";
            relationType = "";
        }
        private void PresentLaunch(string status, bool error = false)
        {
            var box = V(Below(Art("Brand", 54, 54), 20), Below(Text("择境   Decisphere", 23, Dark, true), 12),
                        Below(Copy(status, 14, Muted), 22));
            if (error)
                box.Children.Add(H(RightGap(Btn("重试", Start, "main")), Btn("连接设置", ConnectionDialog)));
            box.MaxWidth = 490;
            box.HorizontalAlignment = HorizontalAlignment.Center;
            box.VerticalAlignment = VerticalAlignment.Center;
            Content = Row("46 *", Caption(), Box(box, Rail, 0, 0, Clear));
        }
        private async Task Poll()
        {
            if (closing || busy || session == null || polling || modalDepth != 0 || connection == null)
                return;
            var usingSession = session;
            polling = true;
            try
            {
                var r = await session.Request("pulse", session.Space, session.Revision, new {}, 8000);
                if (closing || busy || session != usingSession || modalDepth != 0)
                    return;
                var now = r.Obj("data");
                bool changed = r.N("rev") != session.Revision || pulse.S("date") != now.S("date");
                bool indexed = pulse.Obj("memory").B("running") && !now.Obj("memory").B("running");
                bool finished = pulse.S("research") != now.S("research") ||
                                pulse.Obj("discovery").B("ready") != now.Obj("discovery").B("ready") ||
                                pulse.Obj("discovery").S("error") != now.Obj("discovery").S("error");
                pulse = now;
                connection.Text = now.S("text");
                if (section == "mind" && exploreTab == "全库发现")
                {
                    var scan = now.Obj("discovery");
                    if (liveDiscovery != null && liveDiscovery.IsLoaded)
                    {
                        if (!scan.B("ready") && scan.S("error") == "")
                            liveDiscovery.Text = scan.S("stage") + "  " + scan.S("percent");
                        else if (now.S("research") == "研判中" || now.S("research") == "选取证据")
                            liveDiscovery.Text = now.S("researchMessage");
                    }
                    if (discoverySearch != null && discoverySearch.IsLoaded &&
                        discoverySearch.Text != discoveryQuestion)
                    {
                        if (changed || finished || indexed)
                            connection.Text = "有更新 · F5 刷新";
                        return;
                    }
                }
                if ((changed || finished || indexed) && section != "library" && section != "compare" &&
                    section != "family" && section != "settings")
                {
                    var y = scroll.VerticalOffset;
                    await Navigate(section);
                    scroll.ScrollToVerticalOffset(y);
                }
                else if (changed)
                    connection.Text = "有更新 · F5 刷新";
            }
            catch
            {
                if (connection != null)
                    connection.Text = "服务断开 · 重连";
            }
            finally
            {
                polling = false;
            }
        }
        private void Report(Exception e)
        {
            if (Program.Verifying)
            {
                Program.Fail(e);
                Application.Current.Shutdown(2);
                return;
            }
            var owner = Application.Current.Windows.Cast<Window>().LastOrDefault(x => x.IsActive) ?? this;
            MessageBox.Show(owner, Friendly(e), "择境", MessageBoxButton.OK, MessageBoxImage.Information);
        }

        private UIElement Caption()
        {
            var controls = H(Square("min", "最小化",
                                    () =>
                                    {
                                        WindowState = WindowState.Minimized;
                                        return Done();
                                    },
                                    Muted, 14),
                             Square("max", "切换最大化",
                                    () =>
                                    {
                                        ToggleMax();
                                        return Done();
                                    },
                                    Muted, 14),
                             Square("close", "关闭",
                                    () =>
                                    {
                                        Close();
                                        return Done();
                                    },
                                    Muted, 14));
            var drag = new Border { Background = Ink(Clear), Child = new Grid() };
            drag.MouseLeftButtonDown += (o, e) =>
            {
                if (e.ClickCount == 2)
                    ToggleMax();
                else if (e.LeftButton == MouseButtonState.Pressed)
                    DragMove();
            };
            return Col("* a", drag, MarginOf(controls, 0, 0, 8));
        }
        private void ToggleMax()
        {
            WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
        }

        private Button NavigationButton(string key)
        {
            bool on = section == key;
            string color = on ? Main : "#526079";
            var text = H(RightGap(Icon(key, 18, color), 14), Text(titles[key], 14.5, color, on));
            var b = Hit(text, () => Navigate(key, true), 18, 11, on ? "#EAF0FF" : Clear);
            b.Height = 42;
            b.ToolTip = key == "library" ? "查看与搜索资料    Ctrl + F" : titles[key];
            navButtons[key] = b;
            return Below(b, 3);
        }
        private static TextBlock RailLabel(string label)
        {
            return MarginOf(Text(label, 11.5, Light), 18, 10, 0, 7);
        }
        private UIElement Sidebar()
        {
            navButtons.Clear();
            var current = context.Obj("current");
            var brand = H(RightGap(Art("Brand", 38, 38), 12),
                          V(Text("择境", 20.5, Dark, true), Num("Decisphere", 11.5, Muted, false)));
            var choice =
                Hit(Col("* a",
                        V(Below(Text(current.S("name"), 13.5, Dark, true), 5),
                          Text(current.S("city") + (current.B("demo") ? "   ·   虚构案例" : "   ·   决策空间"),
                               11.5, Muted)),
                        Icon("down", 15, Muted)),
                    SpaceDialog, 14, 12, Fade);
            choice.ToolTip = current.S("name") + "   ·   切换决策空间";
            var nav = V(MarginOf(brand, 13, 19, 0, 21), Below(choice, 9), RailLabel("决策"),
                        NavigationButton("board"), NavigationButton("mind"), NavigationButton("compare"),
                        RailLabel("管理"), NavigationButton("library"), NavigationButton("family"),
                        NavigationButton("history"));
            connection = Text(pulse.S("text"), 11.5, Muted);
            var dot = Box(null, "#22AE8F", 0, 5, Clear);
            dot.Width = dot.Height = 8;
            dot.VerticalAlignment = VerticalAlignment.Center;
            var link = Hit(Col("23 * a", RightGap(dot, 13),
                               V(Text(session.Remote ? "远程服务" : "本机服务", 13, Dark, true),
                                 MarginOf(connection, 0, 4)),
                               Icon("right", 14, Light)),
                           ConnectionDialog, 16, 9);
            var bottom = V(NavigationButton("settings"), MarginOf(Rule(), 12, 8, 12, 9), Below(link, 12));
            var rail = Box(Row("* a", Scroller(nav), bottom), Rail, 0, 0, Line);
            rail.BorderThickness = new Thickness(0, 0, 1, 0);
            rail.Padding = Pad(14, 5);
            return rail;
        }
    }
}
