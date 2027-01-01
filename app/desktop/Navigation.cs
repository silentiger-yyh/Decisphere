using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task Navigate(string key, bool reset = false, J initial = null)
        {
            if (session == null || closing)
                return;
            int request = ++navRequest;
            busy = true;
            var sid = session.Space;
            try
            {
                if (reset || key != section)
                    pageOffset = 0;
                context = initial ?? await session.Apply("open");
                if (navRequest != request || session.Space != sid)
                    return;
                pulse = context.Obj("pulse");
                section = key;
                var current = context.Obj("current");

                pageTitle = Text(titles[key], 26, Dark, true);
                subtitle = Text(Program.Showcase && !session.Remote
                                    ? "独立体验   ·   数据单独保存"
                                    : pulse.S("date") + "   ·   版本 " + current.S("rev"),
                                12.5, Program.Showcase && !session.Remote ? Main : Muted);
                var search = Btn("搜索资料", () => Navigate("library", true), "quiet", "search");
                search.ToolTip = "打开资料库   Ctrl + F";
                var top = Col("* a", H(RightGap(pageTitle, 18), subtitle),
                              H(RightGap(search, 12),
                                RightGap(Square("refresh", "刷新工作区  F5", () => Navigate(section)), 15),
                                Btn("收集资料", Collect, "main", "add")));
                var header = V(Caption(), MarginOf(top, 32, 4, 33, 23));
                content = new ContentControl { HorizontalContentAlignment = HorizontalAlignment.Stretch,
                                               VerticalContentAlignment = VerticalAlignment.Top };
                scroll = Scroller(content);
                var area = Row("a *", header, scroll);
                shell = Col("204 *", Sidebar(), area);
                shell.Background = Ink(Paper);
                shell.Margin = WindowState == WindowState.Maximized ? new Thickness(7) : new Thickness(0);
                var view = await Screen(key);
                if (navRequest != request || session.Space != sid)
                    return;
                var wrap = MarginOf(view, 32, 0, 28, 28);
                wrap.MaxWidth = 1560;
                content.Content = wrap;
                Content = shell;
            }
            finally
            {
                if (navRequest == request)
                    busy = false;
            }
        }
        private async Task<FrameworkElement> Screen(string key)
        {
            switch (key)
            {
            case "board":
                return Board(await session.Read("overview", new { mode = mode, offset = pageOffset }));
            case "mind":
                return await Mind();
            case "compare":
                return await Compare();
            case "library":
                return await Library();
            case "family":
                return Family(await session.Read("preferences"));
            case "history":
                return await History();
            case "settings":
                return Settings(await session.Read("models"));
            default:
                throw new NoticeException("此页面不可用。");
            }
        }
        private void Toast(string message)
        {
            if (shell == null || String.IsNullOrWhiteSpace(message) || Program.Verifying)
                return;
            var parent = shell;
            var bubble = Box(Copy(message, 13, White), Dark, 14, 10, Clear);
            bubble.Margin = new Thickness(10, 0, 10, 25);
            bubble.HorizontalAlignment = HorizontalAlignment.Center;
            bubble.VerticalAlignment = VerticalAlignment.Bottom;
            bubble.MaxWidth = 680;
            Grid.SetColumn(bubble, 1);
            Panel.SetZIndex(bubble, 90);
            parent.Children.Add(bubble);
            var hide = new DispatcherTimer { Interval = TimeSpan.FromSeconds(4) };
            hide.Tick += delegate
            {
                hide.Stop();
                parent.Children.Remove(bubble);
            };
            hide.Start();
        }
        private async Task Reload(string notice = "", string go = null)
        {
            var old = scroll == null || go != null ? 0 : scroll.VerticalOffset;
            await Navigate(go ?? section);
            if (old > 0)
                scroll.ScrollToVerticalOffset(old);
            Toast(notice);
        }
        private async Task Changed(string op, object args, string go = null)
        {
            var r = await session.Apply(op, args);
            await Reload(r.S("notice"), go);
        }
        private async Task Explore(string tab,string where="")
        {
            pageOffset = 0;
            objectQuery = "";
            relationType = "";
            discoveryKind = "全部";
            discoveryQuestion = "";
            studyFilter = "按变量合并";
            studyQuery = "";
            exploreTab = tab;
            focus =
                where;
            await Navigate("mind");
        }
        private UIElement Pager(J page, Func<int, Task> jump)
        {
            if (page.N("prev") < 0 && page.N("next") < 0)
                return null;
            var prev = Btn("上一页", () => jump(page.N("prev")), "quiet", "left");
            prev.IsEnabled = page.N("prev") >= 0;
            var next = Btn("下一页", () => jump(page.N("next")), "quiet", "right");
            next.IsEnabled = page.N("next") >= 0;
            return MarginOf(AlignRight(H(prev, next)), 0, 12);
        }
    }
}
