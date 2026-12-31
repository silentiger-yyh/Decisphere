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
        private async Task InspectOutgoing(J plan, string mode, bool subset)
        {
            bool again = true;
            int page = 0;
            while (again)
            {
                again = false;
                var view = page == 0
                               ? plan
                               : await session.Read("research",
                                                    new { action = "preview", mode = mode, reviewRead = subset,
                                                          limit = plan.N("limit"), at = page });
                if (plan.S("ticket") != view.S("ticket") || view.Obj("sample").Count == 0)
                    throw new NoticeException("资料或送读范围已变化。请关闭研判窗口，重新预览。");
                var preview = view.Obj("sample");
                var summary = preview.S("phase") + "   ·   第 " + preview.S("n") + " / " + preview.S("total") +
                              " 批   ·   " + preview.Rows("sources").Count() + " 段";
                var stack = V(
                    Below(Text(summary, 17, Dark, true), 10),
                    Below(Copy("以下是本批送给模型的资料字段。预览不会发送请求，模型指令和输出格式另计。"), 15),
                    Below(Box(V(Below(Text("城市   " + preview.S("city"), 13, Dark, true), 7),
                                Copy("家庭目标   " + (preview.S("goals") == "" ? "未填写" : preview.S("goals")),
                                     13, Dark)),
                              Fade, 14, 10, Clear),
                          13));
                if (preview.Strings("matches").Any())
                {
                    var why = V(Below(
                        Copy("这些是服务端的配对说明，不会作为事实交给模型。未列出的摘录也会提交。"), 10));
                    foreach (var m in preview.Strings("matches"))
                        why.Children.Add(Below(Copy(m, 13, Main), 5));
                    var notes = new Expander { Header = "查看配对说明", Content = MarginOf(why, 14, 12, 4, 7),
                                               Foreground = Ink(Main), FontSize = 13 };
                    stack.Children.Add(Below(notes, 12));
                }
                foreach (var row in preview.Rows("sources"))
                {
                    var head = H(RightGap(Badge(row.S("key"), "blue")),
                                 Text(row.S("nature") + "     " + row.S("date"), 12, Muted));
                    var item = V(Below(head, 6), Copy(row.S("text"), 13.5, Dark));
                    foreach (var m in row.Rows("observations"))
                        item.Children.Add(MarginOf(Copy(m.S("id") + "   " + m.S("label") + "   " + m.S("unit") +
                                                            "     " + m.S("quote"),
                                                        12, Main),
                                                   0, 7));
                    stack.Children.Add(Below(Box(item, White, 15, 10), 10));
                }
                Window dialog = null;
                var pager = Pager(preview, n =>
                                           {
                                               page = n;
                                               again = true;
                                               dialog.Close();
                                               return Done();
                                           });
                dialog = Dialog("核对将发送的资料", stack, 725, 766, pager as FrameworkElement);
                Present(dialog);
            }
        }
    }
}
