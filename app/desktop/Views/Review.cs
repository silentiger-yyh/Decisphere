using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task Review(int offset = 0)
        {
            var d = await session.Read("pendingReview", new { offset = offset });
            var body =
                V(Heading("需要核实的观测", Text(d.S("total") + " 条", 12, Muted),
                          "逐项核对对象、日期和口径。核实一项不会确认整份材料。需要修正读数时请打开原文。"));
            var picks = new List<Func<object>>();
            Window win = null;
            foreach (var r in d.Rows("rows"))
            {
                var item = r;
                var select = Pick(item.B("blocked") ? new[] { "暂跳过", "已否定" }
                                                    : new[] { "暂跳过", "已核实", "已否定" },
                                  "暂跳过");
                var title = V(Below(Text(item.S("value"), 15, Dark, true), 5), Text(item.S("name"), 12, Muted));
                var tag = item.S("check") + "   ·   " + item.S("nature") + "   ·   " + item.S("source") +
                          "   " + item.S("date");
                var head = Col("* 117", RightGap(title), select);
                var link = Btn("打开原文",
                               async () =>
                               {
                                   int version = session.Revision;
                                   await Source(item.S("doc"));
                                   if (win.IsVisible && version != session.Revision)
                                   {
                                       win.Close();
                                       await Review();
                                   }
                               },
                               "link", "doc");
                var line = V(Below(head, 9), Below(Copy(item.S("quote"), 13, Dark), 8),
                             Col("* a", RightGap(Copy(tag, 12, Muted)), link));
                body.Children.Add(Below(Box(line, Paper, 15, 10, Clear), 12));
                picks.Add(() => select.SelectedIndex > 0
                                    ? (object) new { id = item.S("id"), status = select.Text }
                                    : null);
            }
            if (!d.Rows("rows").Any())
                body.Children.Add(Note("当前没有需要核实的观测。"));
            Func<object[]> chosen = () => picks.Select(x => x()).Where(x => x != null).ToArray();
            var pager = Pager(d, async n =>
                                 {
                                     if (chosen().Length > 0 &&
                                         !Confirm("这一页还有未提交的选择，放弃这些选择并翻页吗？"))
                                         return;
                                     win.Close();
                                     await Review(n);
                                 });
            var save = Btn("预览变化",
                           async () =>
                           {
                               var data = new { decisions = chosen() };
                               if (data.decisions.Length == 0)
                                   throw new NoticeException("请先选择要核实或否定的观测。");
                               var preview = await session.Read("previewReview", data);
                               if (!Confirm(preview.S("message") + "\n\n确认提交本页选择？"))
                                   return;
                               await Changed("review", data);
                               win.Close();
                           },
                           "main");
            var actions = Col("* a", pager, d.Rows("rows").Any() ? save : null);
            win = Dialog("集中核实", body, 744, 794, actions);
            Present(win);
        }
    }
}
