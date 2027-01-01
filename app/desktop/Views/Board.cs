using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private FrameworkElement Hero(J d)
        {
            var label = H(RightGap(Icon("spark", 17, Accent), 9),
                          RightGap(Text(d.S("heroLabel"), 13, Main, true), 11), Badge(d.S("basis")));
            var name = Text(d.S("headline"), 25, Dark, true);
            name.ToolTip = d.S("headline");
            var hasScore = d.S("heroScore") != "—";
            var visit = Btn(hasScore ? "查看评分依据" : "查看现有线索",
                            () => hasScore ? Detail(d.S("heroId")) : Explore("总览"), "main",
                            hasScore ? "bars" : "mind");
            var score =
                H(RightGap(Num(d.S("heroScore"), 44, Main), 8), MarginOf(Text("/ 100", 15, Muted), 0, 16));
            var sensitivity = d.Obj("sensitivity");
            var note = sensitivity.S("text");
            if (String.IsNullOrEmpty(note))
                note = d.S("scoreNote");
            var info = V(Below(label, 15), Below(name, hasScore ? 0 : 15), hasScore ? Below(score, 12) : null,
                         Below(Copy(d.S("explanation"), 13.5, "#4F5E7B"), 12),
                         String.IsNullOrEmpty(note) ? null : Below(Copy(note, 12.5, Muted), 14), H(visit));
            info.VerticalAlignment = VerticalAlignment.Center;
            var chart = d.Obj("chart");
            var hasChart = hasScore && (chart.B("radar") || chart.Rows("mini").Any());
            var graphic = hasChart ? ProfileChart(chart) : Journey();
            var panel = Col("1.1* *", MarginOf(info, 26, 23, 8, 23), MarginOf(graphic, 0, 14, 14, 14));
            var box = Box(panel, White, 0, 16);
            box.Background = (Brush)FindResource("Highlight");
            box.MinHeight = 264;
            return box;
        }
        private FrameworkElement TableRow(J r, bool header)
        {
            string layout = "41 1.50* * 91 1.16* 18";
            if (header)
                return Col(layout, Text("排名", 12, Muted), Text("候选对象", 12, Muted),
                           Text(r.S("valueLabel") == "" ? "总成本" : r.S("valueLabel"), 12, Muted),
                           Text("核对状态", 12, Muted),
                           Text(r.S("scoreLabel") == "" ? "匹配分" : r.S("scoreLabel"), 12, Muted));
            var score = V(Below(Num(r.S("score"), 16, r.S("color") == "rust" ? Muted : Dark), 5),
                          ScaleBar(r.D("lo"), r.D("hi"), r.S("color") == "rust" ? "#ADB6CC" : ChartBlue));
            var badge = Badge(r.S("verdict"), r.S("color") == "jade" ? "good" : r.S("color"));
            var value = r.S("comparisonValue");
            var row = Col(layout, Num(r.S("rank"), 13, r.S("rank") == "01" ? Main : Muted),
                          RightGap(Text(r.S("name"), 14, Dark, true), 7),
                          Text(value == "" ? r.S("amount") : value, 13.5, Dark),
                          badge, RightGap(score, 15), Icon("right", 14, Light));
            var hit = Hit(row, () => Detail(r.S("id")), 0, 11);
            hit.ToolTip = r.S("coverage") + "   ·   " + r.S("hint");
            return hit;
        }
        private FrameworkElement NextActions(J d)
        {
            var stack = V(Heading("优先核实", Btn("全部", () => CheckList(), "link", "right")));
            int index = 0;
            foreach (var todo in d.Rows("todo"))
            {
                var item = todo;
                bool alert = item.S("flag") == "冲突";
                var icon = Box(Icon(alert                            ? "alert"
                                    : item.S("tag").Contains("门槛") ? "target"
                                                                     : "doc",
                                    17, alert ? Rust : Gold),
                               alert ? "#FEEDEB" : "#FFF5E7", 8, 9, Clear);
                icon.VerticalAlignment = VerticalAlignment.Top;
                var title = Text(item.S("title"), 13.5, Dark, true);
                title.ToolTip = item.S("title") + "   ·   " + item.S("tag");
                var info = V(Below(title, 5), Copy(item.S("tag") + "   " + item.S("text"), 12.5));
                if (item.S("why") != "" && d.Rows("todo").Count() == 1)
                    info.Children.Add(MarginOf(Copy(item.S("why"), 13, Dark), 0, 8));
                if (index++ > 0)
                    stack.Children.Add(MarginOf(Rule(), 0, 4, 0, 4));
                stack.Children.Add(Hit(Col("46 *", RightGap(icon, 12), info), () => Verification(item), 0, 10));
            }
            if (index == 0)
                stack.Children.Add(Copy(d.S("action")));
            var note = Copy(d.S("certainty"), 12.5, Muted);
            if (!String.IsNullOrEmpty(d.S("certainty")))
                stack.Children.Add(MarginOf(note, 0, 9));
            return Box(stack, White, 21, 16);
        }
        private FrameworkElement SourceMap(J d)
        {
            var map = d.Obj("map");
            var canvas = new Canvas { Width = 294, Height = 86, Background = Ink(Clear) };
            foreach (var line in map.Rows("edges"))
            {
                canvas.Children.Add(new Line { X1 = line.D("x"), Y1 = line.D("y"), X2 = line.D("u"),
                                               Y2 = line.D("v"), Stroke = Ink("#ABBDF0"),
                                               StrokeThickness = 1.1 });
            }
            foreach (var node in map.Rows("nodes"))
            {
                var v = node;
                var radius = v.D("size");
                if (radius > 5)
                    Place(canvas, Spot("#DCE6FF", 25), v.D("x") - 12.5, v.D("y") - 12.5);
                var dot = Spot(radius > 5 ? ChartBlue : v.N("degree") > 0 ? "#809DEA" : "#B4BED5", radius * 2);
                dot.ToolTip = v.S("title");
                Place(canvas, dot, v.D("x") - radius, v.D("y") - radius);
            }
            var viz = new Viewbox { Child = canvas, MaxHeight = 100, Stretch = Stretch.Uniform,
                                    ToolTip = map.S("note") };
            var counts =
                Col("* * *", CountLabel(d.S("active"), "有效资料"), CountLabel(d.S("chains"), "来源链"),
                    CountLabel(map.B("ready") ? map.S("linked") : "…", "有关联资料"));
            var shell =
                V(Heading("全库发现", Square("arrow", "查看发现路径", () => Explore("全库发现"), Main, 18)),
                  Below(counts, 10),
                  map.B("ready") ? (UIElement)Below(viz, 12) : Below(Copy("正在分析资料之间的联系。"), 18),
                  Rule(),
                  MarginOf(Hit(Col("* a", Text("查看关联路径", 13, Main, true), Icon("go", 17, Main)),
                               () => Explore("全库发现"), 0, 7),
                           0, 9),
                  Hit(Col("* a", Text("检查认知盲区", 13, Main, true), Icon("go", 17, Main)),
                      () => BlindSpots(), 0, 7));
            return Box(shell, White, 21, 16);
        }
        private static StackPanel CountLabel(string value, string label)
        {
            return V(Below(Num(value, 23, Dark), 4), Text(label, 12, Muted));
        }
        private FrameworkElement CandidateTable(J d)
        {
            var switcher = H();
            foreach (var label in new[] { "自动", "核实", "探索" })
            {
                var text = label;
                var btn = Btn(text,
                              async () =>
                              {
                                  mode = text;
                                  pageOffset = 0;
                                  await Navigate("board");
                              },
                              mode == label ? "on" : "off");
                btn.ToolTip = text == "核实"   ? "仅看已确认的证据"
                              : text == "探索" ? "加入待核实读数，优先使用家庭权重"
                                               : "优先显示正式结果，依据不足时显示初判";
                switcher.Children.Add(btn);
            }
            var table = V(Heading("候选比较", switcher, d.S("summary")), Below(TableRow(d, true), 12));
            foreach (var row in d.Rows("rows"))
            {
                table.Children.Add(Rule());
                table.Children.Add(TableRow(row, false));
            }
            if (!d.Rows("rows").Any())
                table.Children.Add(Below(Copy("当前层级还没有可比较对象，可在家庭需求里切换层级。")));
            var pager = Pager(d, async n =>
                                 {
                                     pageOffset = n;
                                     await Navigate("board");
                                 });
            if (pager != null)
                table.Children.Add(pager);
            table.Children.Add(Rule());
            table.Children.Add(MarginOf(Col("* a", RightGap(Text(d.S("reason"), 12, Muted)),
                                            Btn("对比推演", () => Navigate("compare"), "link", "compare")),
                                        0, 9));
            return Box(table, White, 21, 16);
        }
        private FrameworkElement Board(J d)
        {
            if (d.B("empty"))
                return Empty(d);
            var insights = Hit(Col("43 * a", RightGap(Icon("mind", 22, Main), 17),
                                   V(Below(Text("新指标", 14, Dark, true), 5),
                                     Text(d.S("candidates") + " 项提议待查看", 12, Muted)),
                                   Icon("go", 16, Main)),
                               () => Explore("指标"), 18, 17);
            var banner = Box(insights, Pale, 0, 13, Clear);
            var right = V(Below(SourceMap(d), 16), banner);
            var board = V(Below(Col("2.12* *", RightGap(Hero(d), 18), NextActions(d)), 18),
                          Col("2.12* *", RightGap(CandidateTable(d), 18), right));
            if (d.Rows("reconsider").Any())
            {
                var n = d.Rows("reconsider").Count();
                var line = Col("* a", Text(n + " 个暂放候选有新变化，按已核实资料重新检查", 14, Dark, true),
                               Btn("查看变化", () => ReviewPaused(d), "link", "right"));
                board.Children.Insert(0, Below(Box(line, Pale, 12, 12, Clear), 16));
            }
            if (d.S("decided") != "" || d.S("final") != "")
                board.Children.Add(
                    MarginOf(Note("家庭决定   " + d.S("decided") + "   " + d.S("final")), 0, 15));
            return board;
        }
    }
}
