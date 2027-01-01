using System.Linq;
using System.Windows;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task BlindSpots(int offset = 0)
        {
            var page = await session.Read("blindSpots", new { mode = mode, offset = offset });
            var summary =
                V(Below(Copy(page.S("scope"))), Below(Text(page.S("geography"), 13, Dark, true), 5),
                  Below(Copy(page.S("time") + page.S("diversity")), 5), Copy(page.S("warning"), 12.5));
            var body = V(Below(Box(summary, Pale, 16, 12, Clear)),
                         Heading("优先检查   ·   " + page.S("total") + " 个候选",
                                 Btn("板块与指标", () => CoverageBreakdown(page), "link", "right")));
            Window win = null;
            foreach (var x in page.Rows("rows"))
            {
                var r = x;
                var check = r.Obj("check");
                var buttons = H();
                if (check.S("title") != "")
                    buttons.Children.Add(Btn("为什么先查", () => Verification(check), "link", "right"));
                buttons.Children.Add(Btn("看依据", () => Detail(r.S("id")), "link", "doc"));
                buttons.Children.Add(Btn("关联资料",
                                         async () =>
                                         {
                                             win.Close();
                                             await ShowLibrary(new J { { "target", r.S("id") } });
                                         },
                                         "link", "search"));
                var facts = "已核实 " + r.S("firm") + " / " + r.S("total") + " 项    ·    " + r.S("docs") +
                            " 份直接资料    ·    " + r.S("chains") + " 条来源链    ·    " + r.S("dates") +
                            " 天    ·    利好 " + r.S("positive") + "   风险 " + r.S("risk");
                var item = V(Below(Col("* a", RightGap(Text(r.S("name"), 14.5, Dark, true)),
                                       Badge(r.S("region"), "grey")),
                                   8),
                             Below(Copy(facts, 12.5), 6));
                if (r.Strings("gaps").Any())
                    item.Children.Add(Below(Copy(string.Join("。", r.Strings("gaps")) + "。", 13, Rust), 7));
                item.Children.Add(Copy(r.S("action"), 13, Dark));
                item.Children.Add(buttons);
                body.Children.Add(Below(Box(item, Paper, 16, 10, Clear), 12));
            }
            if (!page.Rows("rows").Any())
                body.Children.Add(Note("没有当前层级的候选。先核对资料关联对象和家庭比较层级。"));
            var pager = Pager(page, async n =>
                                    {
                                        win.Close();
                                        await BlindSpots(n);
                                    });
            win = Dialog("认知盲区", body, 736, 793, pager as FrameworkElement);
            Present(win);
        }

        private Task CoverageBreakdown(J page)
        {
            var body = V(Heading("指标核实覆盖", null, "分母为当前清单中适用该项的候选数量。"));
            foreach (var r in page.Rows("metrics"))
            {
                body.Children.Add(Below(
                    Col("* 100 90 85", Text(r.S("label") + (r.B("hard") ? " · 门槛" : ""), 13, Dark, true),
                        Copy(r.S("firm") + " / " + r.S("total")), Copy(r.S("conflicts") + " 项冲突"),
                        Copy(r.S("expired") + " 项过期"))));
            }
            body.Children.Add(Heading("板块材料覆盖", null, "分子为有直接资料的候选数。"));
            foreach (var r in page.Rows("regions"))
                body.Children.Add(Below(Col("* a", Text(r.S("name"), 13, Dark, true),
                                            Copy(r.S("covered") + " / " + r.S("total")))));
            Present(Dialog("板块与指标", body, 610, 626));
            return Task.CompletedTask;
        }
    }
}
