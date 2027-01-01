using System;
using System.Windows;
using System.Windows.Controls;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task<FrameworkElement> History()
        {
            var page =
                await session.Read("history", new { offset = pageOffset, onlyJudgments = onlyJudgments });
            var body =
                V(Heading("决策时间线",
                          H(Btn("查询历史原文", () => EditionSearch(""), "", "search"),
                            Btn("记录判断", () => Remember(), "main")),
                          "共 " + page.S("total") + " 条。记录判断可保留当时的建议、家庭理由和原始依据。"),
                  Btn(onlyJudgments ? "显示全部版本" : "只看家庭判断",
                      async () =>
                      {
                          onlyJudgments = !onlyJudgments;
                          pageOffset = 0;
                          await Navigate("history");
                      },
                      "link", "clock"));
            foreach (var entry in page.Rows("rows"))
            {
                var rev = entry.N("rev");
                var text =
                    V(Below(Text(entry.S("title"), 14, Dark, true), 5), Text(entry.S("stamp"), 12, Muted));
                var line = Col("100 * 120", Badge("版本 " + rev, rev == session.Revision ? "jade" : "grey"),
                               text, AlignRight(Btn("回看判断", () => ViewVersion(rev), "link", "clock")));
                body.Children.Add(Rule());
                body.Children.Add(MarginOf(line, 0, 14, 0, 14));
            }
            var pager = Pager(page, async n =>
                                    {
                                        pageOffset = n;
                                        await Navigate("history");
                                    });
            if (pager != null)
                body.Children.Add(pager);
            return Box(body, White, 24);
        }
        private async Task ViewVersion(int rev, int offset = 0)
        {
            var d = await session.Read("viewVersion", new { version = rev, offset = offset });
            var body = V(Below(Recall(d.Obj("recall"), rev)), Below(Text("按现行算法回算该版", 15, Dark, true)),
                         Below(Note(d.S("basis") + "   /   " + d.S("info"))),
                         Heading(d.S("headline"), Num(d.S("heroScore"), 22, Main)),
                         Below(Copy(d.S("explanation"))), Below(Copy(d.S("delta"), 13, Main)));
            Window win = null;
            var attribution = d.Obj("attribution");
            if (attribution.S("note") != "")
            {
                var group = V(Below(Text("对照上一版本", 14, Dark, true)));
                foreach (var t in attribution.Rows("steps"))
                {
                    group.Children.Add(Below(Text(t.S("label"), 14, Dark, true), 6));
                    group.Children.Add(Below(Copy(t.S("summary"), 13, Main), 7));
                    foreach (var item in t.Rows("examples"))
                        group.Children.Add(Below(
                            Copy(item.S("name") + "   " + item.S("desc") + "   ·   " + item.S("why"), 12.5),
                            7));
                }
                group.Children.Add(Copy(attribution.S("note"), 12));
                body.Children.Add(Below(Box(group, Paper, 15, 10, Clear), 14));
            }
            foreach (var item in d.Rows("rows"))
            {
                var id = item.S("id");
                var row =
                    Col("2* 1* 112 22", Text(item.S("name"), 14, Dark, true), Num(item.S("score"), 15, Main),
                        Badge(item.S("verdict"), item.S("color")), Icon("right", 15, Muted));
                body.Children.Add(Rule());
                body.Children.Add(Hit(row, () => Detail(id, null, rev), 0, 14));
            }
            var page = Pager(d, async n =>
                                {
                                    win.Close();
                                    await ViewVersion(rev, n);
                                });
            if (page != null)
                body.Children.Add(page);
            body.Children.Add(MarginOf(Copy("按当前规则版本 " + d.S("version") +
                                            " 回算。恢复会生成新版本，保留之后的历史并停止跨资料自动研判。"),
                                       0, 16));
            var action = Btn("恢复到这一版", async () =>
                                             {
                                                 if (!Confirm("将当前资料、对象和家庭规则恢复到版本 " + rev +
                                                              "？变更历史仍会保留。"))
                                                     return;
                                                 await Changed("restore", new { version = rev }, "board");
                                                 win.Close();
                                             });
            win =
                Dialog("回看版本 " + rev, body, 672, 693, rev == session.Revision ? null : AlignRight(action));
            Present(win);
        }
    }
}
