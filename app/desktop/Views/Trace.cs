using System;
using System.Windows;
using System.Windows.Controls;
using System.Threading.Tasks;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task TraceObject(string id, string tab = "关联路径", int offset = 0)
        {
            var d = await session.Read("trace", new { id = id, tab = tab, offset = offset });
            Window win = null;
            Func<string, int, Task> show = async (k, n) =>
            {
                win.Close();
                await TraceObject(id, k, n);
            };
            var menu = H();
            foreach (var name in new[] { "关联路径", "条件推演", "历史引用" })
            {
                var k = name;
                if (!d.B("plan") && k == "条件推演")
                    continue;
                menu.Children.Add(RightGap(Btn(k, () => show(k, 0), tab == k ? "on" : "off"), 6));
            }
            var body = V(Heading(d.S("name"), Text("共 " + d.S("total") + " 条", 12, Muted)), Below(menu, 14),
                         Below(Note(d.S("note")), 18));
            if (d.N("total") == 0)
                body.Children.Add(
                    Copy("暂时没有可以展开的记录。在原始资料中补充观测时，可以指定成立所需的规划条件。"));
            foreach (var r in d.Rows("rows"))
            {
                var item = r;
                if (tab == "历史引用")
                {
                    var title =
                        V(Below(Text("版本 " + item.S("rev") + "    " + item.S("title"), 14, Dark, true), 6),
                          Below(Copy(item.S("date") + "   ·   " + item.S("summary")), 7),
                          Copy(String.Join("\n", item.Strings("examples")), 12, Muted));
                    body.Children.Add(Below(Hit(Col("* a", title, Icon("right", 16, Accent)),
                                                () => ViewVersion(item.N("rev")), 15, 13, Paper)));
                    continue;
                }
                var panel = V(Below(Text(item.S("title"), 15, Dark, true), 6),
                              Below(Copy(item.S("summary"), 13, Accent), 12));
                foreach (var step in item.Rows("details"))
                {
                    var entry = step;
                    var path = V(Below(Copy(entry.S("path"), 13, Dark), 6), Copy(entry.S("body"), 12, Muted));
                    panel.Children.Add(Rule());
                    panel.Children.Add(Hit(Col("* a", RightGap(path), Text("查看依据   →", 12, Accent)),
                                           () => Source(entry.S("doc")), 0, 10));
                }
                body.Children.Add(Below(Box(panel, Paper, 15, 9, Clear), 13));
            }
            var pager = Pager(d, n => show(tab, n));
            if (pager != null)
                body.Children.Add(pager);
            win = Dialog("追溯影响", body, 725, 760);
            Present(win);
        }
    }
}
