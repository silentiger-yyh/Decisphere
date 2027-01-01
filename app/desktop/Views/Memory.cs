using System;
using System.Windows;
using System.Windows.Controls;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private bool onlyJudgments;

        private Task ReviewPaused(J board)
        {
            var body = V(Below(Note("这里只比较已核实的读数。候选仍在暂放清单中，改变比较状态需要你确认。")));
            Window win = null;
            foreach (var row in board.Rows("reconsider"))
            {
                var item = row;
                var id = item.S("id");
                var card = V(Heading(item.S("name"), Badge("暂放中", "gold")),
                             Below(Text(item.S("why"), 14, Main, true)),
                             Below(Copy(item.S("date") + " 暂放   ·   " +
                                        (item.S("reason") == "" ? "未填写原因" : item.S("reason")))));
                foreach (var x in item.Rows("changes"))
                {
                    var fact = x;
                    card.Children.Add(Below(Copy(fact.S("kind") + "   " + fact.S("description"))));
                    var links = H();
                    if (fact.S("oldDoc") != "")
                        links.Children.Add(
                            Btn("当时原文", () => Source(fact.S("oldDoc"), item.N("rev")), "link", "doc"));
                    if (fact.S("doc") != "")
                        links.Children.Add(Btn("现在原文", () => Source(fact.S("doc")), "link", "doc"));
                    card.Children.Add(links);
                }
                card.Children.Add(Below(Copy("分数   " + item.S("before") + "  →  " + item.S("after") + "    " +
                                             item.S("remaining"))));
                card.Children.Add(H(Btn("回看当时", () => ViewVersion(item.N("rev")), "link", "clock"),
                                    Btn("当前依据", () => Detail(id), "link", "right"),
                                    Btn("继续暂放",
                                        async () =>
                                        {
                                            await Changed("keepPaused",
                                                          new { id = id, token = item.S("token") });
                                            win.Close();
                                        },
                                        "quiet"),
                                    Btn("更改比较状态",
                                        async () =>
                                        {
                                            win.Close();
                                            await Entity(id);
                                        },
                                        "main")));
                body.Children.Add(Below(Box(card, Paper, 18, 12, Clear), 13));
            }
            win = Dialog("暂放候选的新变化", body, 723, 671);
            Present(win);
            return Task.CompletedTask;
        }

        private async Task Remember()
        {
            var d = await session.Read("overview", new { mode = "自动" });
            var note = Input("", 131);
            note.MaxLength = 3000;
            var form = V(Below(Note("保留当前家庭规则、有效资料和自动模式的判断。情景试算不会写成事实。")),
                         Heading(d.S("headline"), Num(d.S("heroScore"), 18, Main)),
                         Below(Copy(d.S("basis") + "   /   " + d.S("explanation"))),
                         Field("我们为什么保留或放下这个选择？还有什么待核实？", note));
            await SaveForm("记录家庭判断", form, "保存到时间线", "remember",
                           () => new { note = note.Text, basisRevision = d.N("revision") }, 653, 556);
        }

        private FrameworkElement Recall(J data, int rev)
        {
            var then = data.Obj("original");
            var block = V(Below(Text("当时的判断", 15, Dark, true)));
            if (then.S("note") != "")
            {
                block.Children.Add(Below(Copy(then.S("note"), 14, Dark)));
                block.Children.Add(Below(Copy(then.S("date") + "   /   " + then.S("basis") + "   /   " +
                                                  then.S("title") + "   " + then.S("match"),
                                              13, Main)));
                block.Children.Add(Below(Copy(then.S("rationale") + "   " + then.S("next"))));
                foreach (var anchor in then.Rows("anchors"))
                {
                    var a = anchor;
                    block.Children.Add(Btn(a.S("label") + "   " + a.S("reading") + "   ·   当时原文",
                                           () => Source(a.S("doc"), rev), "link", "doc"));
                }
            }
            if (data.S("goals") != "")
                block.Children.Add(Below(Copy("当时目标   " + data.S("goals"))));
            if (data.S("earlier") != "" || data.S("selected") != "")
                block.Children.Add(Below(Copy("当时决定   " + data.S("selected") + "   " + data.S("earlier"))));
            block.Children.Add(Below(Copy(data.S("note"), 12.5)));
            block.Children.Add(Below(
                Text("对照今天   " + data.S("date") + "   ·   " + data.S("today") + "   " + data.S("score"), 14,
                     Main, true)));
            block.Children.Add(Below(Copy(data.S("stable") + data.S("family"))));
            var changes = data.Obj("comparison");
            foreach (var diff in changes.Rows("steps"))
            {
                block.Children.Add(Below(Text(diff.S("label") + "   " + diff.S("summary"), 13, Dark, true)));
                foreach (var example in diff.Rows("examples"))
                    block.Children.Add(Below(
                        Copy(example.S("name") + "   " + example.S("desc") + "   " + example.S("why"), 12.5)));
            }
            block.Children.Add(Copy(changes.S("note"), 12));
            return Box(block, Pale, 16, 12, Clear);
        }
    }
}
