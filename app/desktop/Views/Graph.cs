using System;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Controls;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        // Coordinates, label collision resolution, edge weights, camera and text
        // are returned by the service. No client projection or graph inference.
        private async Task<FrameworkElement> Graph()
        {
            var host = new ContentControl { HorizontalContentAlignment = HorizontalAlignment.Stretch };
            var frame = await session.Read("graph", new { focus = focus });
            RenderGraph(host, frame, new List<Tuple<J, string>>());
            return host;
        }
        private void RenderGraph(ContentControl host, J frame, List<Tuple<J, string>> history,
                                 string selectedId = "")
        {
            focus = frame.S("focus");
            string selectedObject = focus;
            Action remember = () =>
            {
                history.Add(Tuple.Create(frame, selectedId));
                if (history.Count > 16)
                    history.RemoveAt(0);
            };
            Func<string, string, string, Task> open = async (destination, id, metric) =>
            {
                var next = await session.Read(
                    "graph", new { view = destination, focus = id,
                                   axes = metric == "" ? frame.Strings("axes").ToArray() : new[] { metric } });
                remember();
                RenderGraph(host, next, history);
            };
            var canvas =
                new Canvas { Width = 950, Height = 596, ClipToBounds = true, Background = Ink("#FFFFFF") };
            var view = new Viewbox { Child = canvas, Stretch = Stretch.Uniform,
                                     StretchDirection = StretchDirection.Both };
            var pick =
                Pick(new[] { "认知关联", "全局对照", "指标空间", "地理位置", "时间演变" }, frame.S("view"));
            var target = Choices(frame.Rows("choices"), frame.S("focus"), "选择对象");
            var chosen = frame.Strings("axes").ToArray();
            var axes = Enumerable.Range(0, 3)
                           .Select(i => Choices(frame.Rows("axisChoices"), chosen.ElementAtOrDefault(i) ?? "",
                                                "选择指标"))
                           .ToArray();
            int serial = 0;
            Func<string, Task> rotate = async command =>
            {
                int ticket = ++serial;
                bool switching = (string)pick.SelectedItem != frame.S("view");
                var next = await session.Read(
                    "graph", new { view = pick.SelectedItem as string,
                                   focus = switching                ? selectedObject
                                           : Selected(target) == "" ? frame.S("focus")
                                                                    : Selected(target),
                                   yaw = frame.D("yaw"), pitch = frame.D("pitch"), zoom = frame.D("zoom"),
                                   rotate = command,
                                   axes = axes.Select(c => Selected(c)).Where(t => t != "").ToArray() });
                if (ticket == serial)
                {
                    bool moved = switching || next.S("focus") != frame.S("focus");
                    if (moved)
                        remember();
                    RenderGraph(host, next, history, moved ? "" : selectedId);
                }
            };
            var controls =
                Col("150 * a", RightGap(pick), RightGap(target, 12),
                    H(Square("left", "向左旋转", () => rotate("left")),
                      Square("right", "向右旋转", () => rotate("right")),
                      Square("up", "增加俯角", () => rotate("up")),
                      Square("down", "减小俯角", () => rotate("down")),
                      Square("add", "放大", () => rotate("in")), Square("min", "缩小", () => rotate("out")),
                      Square("refresh", "重置视角", () => rotate("reset"))));
            pick.SelectionChanged += async (o, e) =>
            {
                try
                {
                    await rotate("");
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            target.SelectionChanged += async (o, e) =>
            {
                try
                {
                    await rotate("");
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            foreach (var axis in axes)
                axis.SelectionChanged += async (o, e) =>
                {
                    try
                    {
                        await rotate("");
                    }
                    catch (Exception ex)
                    {
                        Report(ex);
                    }
                };
            Point? origin = null;
            canvas.MouseLeftButtonDown += (o, e) =>
            {
                if (e.OriginalSource != canvas)
                    return;
                origin = e.GetPosition(canvas);
                canvas.CaptureMouse();
                e.Handled = true;
            };
            canvas.MouseLeftButtonUp += async (o, e) =>
            {
                if (!origin.HasValue)
                    return;
                var from = origin.Value;
                var to = e.GetPosition(canvas);
                origin = null;
                canvas.ReleaseMouseCapture();
                e.Handled = true;
                try
                {
                    var next = await session.Read(
                        "graph", new { view = pick.SelectedItem as string, focus = frame.S("focus"),
                                       yaw = frame.D("yaw"), pitch = frame.D("pitch"), zoom = frame.D("zoom"),
                                       axes = frame.Strings("axes").ToArray(),
                                       drag = new { x = from.X, y = from.Y, endX = to.X, endY = to.Y } });
                    RenderGraph(host, next, history, selectedId);
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            var pane = V();
            var info = new ContentControl { VerticalContentAlignment = VerticalAlignment.Top,
                                            HorizontalContentAlignment = HorizontalAlignment.Stretch };
            Action<J> select = node =>
            {
                if (node == null)
                {
                    info.Content = Copy("没有可显示的坐标或关联。请补充对象、证据或经纬度。");
                    return;
                }
                selectedId = node.S("id");
                selectedObject =
                    node.S("action") == "detail" || node.S("action") == "entity" || node.S("action") == "focus"
                        ? node.S("target")
                        : frame.S("focus");
                var adjacent = node.Strings("neighbors");
                foreach (UIElement el in canvas.Children)
                {
                    var b = el as Button;
                    var line = el as System.Windows.Shapes.Line;
                    if (b != null && b.Tag != null)
                        b.Opacity = node.B("main") || !adjacent.Any() || (string)b.Tag == node.S("id") ||
                                            adjacent.Contains((string)b.Tag)
                                        ? 1
                                        : .53;
                    if (line != null && line.Tag != null)
                    {
                        var data = (J)line.Tag;
                        bool direct = data.S("a") == node.S("id") || data.S("b") == node.S("id");
                        line.Stroke = Ink(direct ? "#7384F3" : data.S("color"));
                        line.Opacity = direct ? .92 : .55;
                        line.StrokeThickness = direct ? 2 : 1.1;
                    }
                }
                var about =
                    V(Below(Badge(node.S("kind"), "jade"), 14),
                      Below(Text(node.S("full"), 17, Dark, true, true), 7), Below(Copy(node.S("detail")), 14),
                      Below(Rule(), 13),
                      Below(Text(frame.S("view") == "指标空间" ? "坐标读数" : "邻接信息", 13, Dark, true), 12));
                foreach (var t in node.Strings("secondary"))
                    about.Children.Add(Below(Copy(t, 12.5), 9));
                var action = node.S("action");
                var key = node.S("target");
                if (action == "detail")
                    about.Children.Add(MarginOf(Btn("查看评分依据", () => Detail(key), "main"), 0, 14));
                if (action == "doc")
                    about.Children.Add(MarginOf(Btn("打开原文", () => Source(key), "main", "doc"), 0, 14));
                if (action == "focus")
                    about.Children.Add(
                        MarginOf(Btn("以此为中心", () => open("认知关联", key, ""), "main"), 0, 14));
                if (action == "detail" || action == "entity" || action == "focus")
                    about.Children.Add(MarginOf(Btn("追溯影响", () => TraceObject(key), "link"), 0, 10));
                if (action == "entity" || action == "focus")
                    about.Children.Add(MarginOf(Btn("对象档案", () => Entity(key)), 0, 10));
                if (action == "household")
                    about.Children.Add(MarginOf(Btn("家庭需求", () => Navigate("family")), 0, 10));
                if (action == "link")
                {
                    var link = node.Obj("finding");
                    if (link.S("title") != "")
                        about.Children.Add(MarginOf(Btn("展开研判", () => Finding(link), "main"), 0, 12));
                }
                if (node.S("doc") != "" && action != "doc")
                    about.Children.Add(MarginOf(Btn("查看引用", () => Source(node.S("doc")), "link"), 0, 10));
                foreach (var row in node.Rows("linked"))
                {
                    var link = row;
                    var links = H();
                    if (link.B("geo"))
                        links.Children.Add(Btn("地图", () => open("地理位置", link.S("id"), ""), "link"));
                    if (link.B("history"))
                        links.Children.Add(
                            Btn("时间", () => open("时间演变", link.S("id"), link.S("metric")), "link"));
                    if (frame.S("view") != "认知关联" || frame.S("focus") != link.S("id"))
                        links.Children.Add(Btn("关系", () => open("认知关联", link.S("id"), ""), "link"));
                    about.Children.Add(MarginOf(Rule(), 0, 11, 0, 9));
                    if (action == "detail" && key == link.S("id"))
                        about.Children.Add(Below(Text("位置与时间", 13, Dark, true), 6));
                    else
                    {
                        var caption = Text(link.S("name") + "   " + link.S("score"), 13, Main, true, true);
                        caption.ToolTip = "查看评分依据";
                        about.Children.Add(Hit(caption, () => Detail(link.S("id")), 0, 4));
                        about.Children.Add(Copy(link.S("relation") + "   ·   " + link.S("evidence"), 12.5));
                    }
                    about.Children.Add(Copy(link.S("where") + "   ·   " + link.S("when"), 12));
                    about.Children.Add(links);
                }
                if (node.N("others") > 0)
                    about.Children.Add(Copy("另有关联候选 " + node.S("others") + " 个，可切换关注对象。", 12));
                info.Content = about;
            };
            foreach (var line in frame.Rows("lines"))
            {
                var edge = new System.Windows.Shapes.Line { X1 = line.D("x"),
                                                            Y1 = line.D("y"),
                                                            X2 = line.D("x2"),
                                                            Y2 = line.D("y2"),
                                                            Stroke = Ink(line.S("color")),
                                                            StrokeThickness = line.D("width"),
                                                            IsHitTestVisible = false };
                if (line.B("dash"))
                    edge.StrokeDashArray = new DoubleCollection { 4, 4 };
                edge.Tag = line;
                canvas.Children.Add(edge);
            }
            foreach (var tick in frame.Rows("ticks"))
            {
                var t = Text(tick.S("text"), 16, tick.S("color"), true);
                t.IsHitTestVisible = false;
                Canvas.SetTop(t, tick.D("y"));
                Canvas.SetLeft(t, tick.D("x"));
                canvas.Children.Add(t);
            }
            foreach (var n in frame.Rows("nodes"))
            {
                var node = n;
                var s = node.D("size");
                var dot = new Ellipse { Width = s, Height = s, Fill = Ink(node.S("color")),
                                        Stroke = Ink("#FFFFFF"), StrokeThickness = node.B("main") ? 2 : 1 };
                var button = Hit(dot, () =>
                                      {
                                          select(node);
                                          return Done();
                                      });
                button.Tag = node.S("id");
                button.ToolTip = node.S("full") + "   " + node.S("detail");
                Canvas.SetLeft(button, node.D("left"));
                Canvas.SetTop(button, node.D("top"));
                canvas.Children.Add(button);
                if (!node.B("show"))
                    continue;
                var name = Text(node.S("name"), node.B("main") ? 16 : 14.5, Dark, true);
                name.TextAlignment = TextAlignment.Center;
                var note = Text(node.S("info"), 12.5, node.S("color"));
                note.TextAlignment = TextAlignment.Center;
                var card = Hit(V(name, note),
                               () =>
                               {
                                   select(node);
                                   return Done();
                               },
                               4, 3, "#F8FFFFFF");
                card.Tag = node.S("id");
                card.Width = node.D("labelWidth");
                card.ToolTip = button.ToolTip;
                Canvas.SetLeft(card, node.D("labelLeft"));
                Canvas.SetTop(card, node.D("labelTop"));
                canvas.Children.Add(card);
            }
            var nodes = frame.Rows("nodes");
            select(nodes.FirstOrDefault(n => n.S("id") == selectedId) ??
                   nodes.FirstOrDefault(n => n.B("preselect")) ??
                   (frame.S("focusNote") == "" ? nodes.FirstOrDefault() : null));
            var legend = H();
            foreach (var k in frame.Rows("legend"))
            {
                var dot = new Ellipse { Width = 8, Height = 8, Fill = Ink(k.S("color")) };
                legend.Children.Add(RightGap(H(RightGap(dot, 5), Text(k.S("title"), 12, "#566681")), 14));
            }
            var canvasArea = Box(
                V(view, MarginOf(Col("* a", legend, Text(frame.S("count"), 11.5, "#7787A2")), 13, 3, 13, 13)),
                "#FFFFFF", 5, 12, Clear);
            if (history.Count > 0)
                pane.Children.Add(Below(Btn("返回上一视角",
                                            () =>
                                            {
                                                var previous = history[history.Count - 1];
                                                history.RemoveAt(history.Count - 1);
                                                RenderGraph(host, previous.Item1, history, previous.Item2);
                                                return Done();
                                            },
                                            "link", "left"),
                                        7));
            pane.Children.Add(Below(controls, 14));
            if (frame.S("focusNote") != "")
                pane.Children.Add(Below(Note(frame.S("focusNote"), "gold")));
            if (pick.Text == "指标空间")
                pane.Children.Add(Below(Col("* * *", RightGap(axes[0]), RightGap(axes[1]), axes[2])));
            if (pick.Text == "时间演变")
                pane.Children.Add(Below(axes[0]));
            var detailPanel = Box(V(Heading("节点详情"), info), White, 18);
            var graphPanel = Col("* 256", RightGap(canvasArea, 14), detailPanel);
            graphPanel.SizeChanged += delegate
            {
                bool narrow = graphPanel.ActualWidth < 880;
                graphPanel.ColumnDefinitions[1].Width = narrow ? new GridLength(0) : new GridLength(256);
                Grid.SetRow(detailPanel, narrow ? 1 : 0);
                Grid.SetColumn(detailPanel, narrow ? 0 : 1);
                detailPanel.Margin = narrow ? new Thickness(0, 12, 14, 0) : new Thickness(0);
                canvasArea.VerticalAlignment = VerticalAlignment.Top;
            };
            graphPanel.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            graphPanel.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            pane.Children.Add(graphPanel);
            pane.Children.Add(
                MarginOf(Copy(frame.S("description") + " 拖动空白处旋转，点击节点查看联系。", 13), 0, 13));
            host.Content = pane;
        }
    }
}
