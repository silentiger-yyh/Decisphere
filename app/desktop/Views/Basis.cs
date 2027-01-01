using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task CellReferences(string id, string key, object scenario, int version, int offset = 0)
        {
            var page = await session.Read("references",
                                          new { id = id, key = key, mode = version > 0 ? "自动" : mode,
                                                scenario = scenario, offset = offset, version = version });
            Window win = null;
            var body =
                V(Heading(page.S("label"), null, "共 " + page.S("total") + " 条读数，包括未采纳的记录。"));
            foreach (var r in page.Rows("rows"))
                body.Children.Add(Reference(r, version));
            var pager = Pager(page, async n =>
                                    {
                                        win.Close();
                                        await CellReferences(id, key, scenario, version, n);
                                    });
            win = Dialog("读数依据", body, 715, 745, pager as FrameworkElement);
            Present(win);
        }
        private async Task Detail(string id, object scenario = null, int version = 0)
        {
            int before = session.Revision;
            var d = await session.Read("detail", new { id = id, mode = version > 0 ? "自动" : mode,
                                                       scenario = scenario, version = version });
            var header = Box(
                Col("* a",
                    V(Below(H(RightGap(Badge(d.S("verdict"), d.S("color"))), Badge(d.S("basis"), "blue")), 10),
                      Text(d.S("name"), 21, Dark, true), MarginOf(Copy(d.S("summary"), 13), 0, 7)),
                    Center(V(Num(d.S("score"), 30, Main), Text(d.S("coverage"), 12, Muted)))),
                Paper, 18, 10, Clear);
            var a = d.Obj("audit");
            var quality = Col("1.18* *",
                              RightGap(V(Below(Text("证据状况    " + a.S("summary"), 14, Main, true), 7),
                                         Copy(a.S("scope"), 12.5)),
                                       20),
                              V(Below(Text("信息完整度    " + a.S("complete"), 14, Main, true), 7),
                                Copy(a.S("explain"), 12.5)));
            quality.ToolTip = a.S("meaning");
            var body =
                V(Below(header, 15), Below(quality, 15), Below(Copy(d.S("rule") + " " + d.S("terms")), 19),
                  Heading("单项贡献", null, "展开一项，逐步核对权重、计算和原始依据。"));
            body.Children.Add(
                Below(Col("2* 1.2* 1* 1.05* 1* 20", Text("指标", 12, Muted), Text("读数", 12, Muted),
                          Text("权重", 12, Muted), Text("贡献分", 12, Muted), Text("依据", 12, Muted)),
                      9));
            bool expanded = false;
            foreach (var c in d.Rows("cells"))
            {
                var cell = c;
                bool problem = c.S("gate") != "通过" || c.S("flag") == "冲突";
                var extra = V();
                var glyph = Icon("down", 15, Muted);
                var state = Badge(c.S("flag"), problem ? "rust" : c.S("flag") == "确定" ? "jade" : "gold");
                var columns = Col("2* 1.2* 1* 1.05* 1* 20", RightGap(Text(c.S("label"), 13, Dark, true), 9),
                                  Text(c.S("value"), 13), Num(c.S("weight"), 13, Muted, false),
                                  Num(c.S("points"), 15, Accent), state, glyph);
                var line = Hit(columns,
                               () =>
                               {
                                   extra.Visibility =
                                       extra.IsVisible ? Visibility.Collapsed : Visibility.Visible;
                                   return Done();
                               },
                               0, 10);
                var intro = V(Below(Copy(c.S("reason") + "   ·   " + c.S("limit"), 13, Dark), 6),
                              Copy(c.S("formula"), 12.5));
                foreach (var hypothesis in c.Strings("branches"))
                    intro.Children.Add(MarginOf(Copy(hypothesis, 12, Dark), 0, 6));
                if (c.S("evidence") != "")
                    intro.Children.Add(MarginOf(Copy(c.S("evidence"), 12, Accent), 0, 6));
                extra.Children.Add(Below(Box(intro, Paper, 13, 8, Clear), 9));
                foreach (var r in c.Rows("references"))
                {
                    var source = r;
                    var head = Col("* a", RightGap(Text(r.S("subject"), 13, Dark, true)),
                                   Text(r.S("date") + "   ·   " + r.S("check"), 12, Muted));
                    var desc = V(
                        Below(head, 6), Below(Copy(r.S("quote"), 13, Dark), 7),
                        Col("* a", Copy(r.S("method") + "   ·   " + r.S("role") + "   ·   " + r.S("value"), 12),
                            Text("查看原件   →", 12, Accent, true)));
                    extra.Children.Add(
                        Below(Hit(desc, () => Source(source.S("doc"), version), 16, 13, "#F1F4FF"), 8));
                }
                if (c.N("total") > 4)
                    extra.Children.Add(Btn("查看全部 " + c.S("total") + " 条依据",
                                           () => CellReferences(id, cell.S("key"), scenario, version), "link",
                                           "right"));
                if (!c.Rows("references").Any())
                    extra.Children.Add(Below(Copy("还没有可追溯到这个对象的材料。"), 10));
                foreach (var item in c.Rows("inspiration"))
                {
                    var origin = item;
                    if (origin.S("doc") != "")
                        extra.Children.Add(
                            Btn(origin.S("caption"), () => Source(origin.S("doc"), version), "link", "right"));
                }
                if (version == 0 && scenario == null && c.B("canMeasure"))
                    extra.Children.Add(Below(Btn("记录实测", () => Measure(cell.S("key"), id), "link", "add")));
                extra.Visibility = problem && !expanded ? Visibility.Visible : Visibility.Collapsed;
                expanded |= problem;
                body.Children.Add(Rule());
                body.Children.Add(line);
                body.Children.Add(extra);
            }
            body.Children.Add(Rule());
            if (d.Rows("diffs").Any())
            {
                body.Children.Add(MarginOf(
                    Heading("与 " + d.S("other") + " 相比", null, "从左到右为当前对象读数、对方读数与分差。"),
                    0, 23));
                var chart = V();
                foreach (var diff in d.Rows("diffs"))
                {
                    chart.Children.Add(Below(Col("1.8* * * 95", Text(diff.S("metric"), 13, Dark, true),
                                                 Text(diff.S("left"), 13), Text(diff.S("right"), 13, Muted),
                                                 Num(diff.S("points") + " 分", 14, Accent)),
                                             9));
                }
                foreach (var t in d.Strings("shifts"))
                    chart.Children.Add(MarginOf(Copy(t), 0, 6));
                body.Children.Add(Box(chart, White, 15, 9));
            }
            if (d.Rows("risks").Any())
            {
                body.Children.Add(MarginOf(Heading("如果撤回一条来源链", null,
                                                   "保持规则和试算锚点不变，连同同源转载一起撤回。仅作模拟。"),
                                           0, 23));
                foreach (var risk in d.Rows("risks"))
                {
                    var x = risk;
                    var name = V(Below(Text(x.S("title"), 13, Dark, true), 4),
                                 Text(x.S("metrics") + "   ·   " + x.S("count") + " 份同源材料", 12, Muted));
                    var impact = V(
                        Below(Num(x.S("before") + "  →  " + x.S("after"), 14, x.B("changed") ? Rust : Main), 4),
                        Text("撤回后领先   " + x.S("headline"), 12, Muted));
                    body.Children.Add(Hit(Col("* 230 18", name, impact, Icon("right", 14, Muted)),
                                          () => Source(x.S("doc"), version), 0, 11));
                    body.Children.Add(Rule());
                }
            }
            body.Children.Add(
                MarginOf(Copy("空间版本 " + d.S("rev") + "   /   规则版本 " + d.S("version"), 12), 0, 16));
            Window win = null;
            var tools = H(RightGap(Btn("查看关系图",
                                       async () =>
                                       {
                                           win.Close();
                                           await Explore("三维关系", id);
                                       },
                                       "", "cube")),
                          Btn("推演家庭条件",
                              async () =>
                              {
                                  win.Close();
                                  await Navigate("compare");
                              },
                              "main", "compare"));
            win = Dialog(version > 0 ? "版本 " + version + " 的评分依据" : "评分依据", body, 794, 827,
                         version > 0 ? null : AlignRight(tools));
            win.Activated += delegate
            {
                if (win.IsVisible && session.Revision != before)
                    win.Close();
            };
            Present(win);
        }
    }
}
