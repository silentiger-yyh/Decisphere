using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Threading.Tasks;
using System.Collections.Generic;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task CheckList(int offset = 0)
        {
            var page = await session.Read("verificationList", new { mode = mode, offset = offset });
            var items = V(Heading("优先核实   ·   " + page.S("total") + " 项",
                                  Btn("资料复核", () => Review(), "link", "doc"),
                                  "先查影响资格和排序的缺口。预计核实耗时相同或未知时，按决策影响排序。"));
            Window win = null;
            foreach (var row in page.Rows("rows"))
            {
                var item = row;
                var label = Col("* a", RightGap(Text(item.S("title"), 14, Dark, true, true)),
                                Badge(item.S("tag"), "blue"));
                items.Children.Add(Below(Hit(V(Below(label, 5), Copy(item.S("text"), 13)),
                                             async () =>
                                             {
                                                 win.Close();
                                                 await Verification(item);
                                             },
                                             14, 13, Paper),
                                         9));
            }
            if (!page.Rows("rows").Any())
                items.Children.Add(Note("没有未解决的比较项。可在资料复核中检查未采用的观测。"));
            var pager = Pager(page, async n =>
                                    {
                                        win.Close();
                                        await CheckList(n);
                                    });
            win = Dialog("查看全部核实项", items, 720, 758, pager as FrameworkElement);
            Present(win);
        }
        private async Task Verification(J item)
        {
            if (!item.Rows("inputs").Any())
            {
                await Detail(item.S("id"));
                return;
            }
            var rev = session.Revision;
            var body = V(Below(Col("* a", RightGap(Text(item.S("title"), 17, Dark, true, true)),
                                   Badge(item.S("tag"), "blue"))),
                         Below(Copy(item.S("current"), 13)), Below(Note(item.S("text"))),
                         item.S("why") == "" ? null : Below(Copy(item.S("why"), 13)),
                         Below(Copy(item.S("good"), 14, Dark), 7), Below(Copy(item.S("bad"), 14, Dark), 18),
                         Heading("假设读数", null, "可只填一项，也可同时填写多项。空白项保留原状。"));
            var fields = new List<Tuple<string, TextBox>>();
            var result = Copy("试算不会更改原文、核实状态或家庭规则。", 13, Main);
            foreach (var row in item.Rows("inputs"))
            {
                var v = Input();
                fields.Add(Tuple.Create(row.S("key"), v));
                var options = H();
                foreach (var raw in row.Strings("options"))
                {
                    var text = raw;
                    options.Children.Add(RightGap(Btn(text,
                                                      () =>
                                                      {
                                                          v.Text = text;
                                                          return Done();
                                                      },
                                                      "quiet"),
                                                  4));
                }
                body.Children.Add(Field(row.S("label") + "（" + row.S("unit") + "）", v, row.S("bound")));
                if (row.Strings("options").Any())
                    body.Children.Add(Below(options));
                v.TextChanged += delegate
                {
                    result.Text = "读数有变化，请重新试算。";
                };
            }
            var run = Btn("只读试算",
                          async () =>
                          {
                              var values = fields.Where(x => x.Item2.Text.Trim() != "")
                                               .Select(x => new { key = x.Item1, value = x.Item2.Text.Trim() })
                                               .ToArray();
                              if (values.Length == 0)
                              {
                                  result.Text = "请至少填写一项假设读数。";
                                  return;
                              }
                              var trial = await session.Read(
                                  "verificationTrial",
                                  new { id = item.S("id"), entries = values, mode = mode, revision = rev });
                              result.Text = trial.S("summary");
                          },
                          "main", "compare");
            body.Children.Add(Below(Col("a *", RightGap(run, 14), result), 14));
            foreach (var source in item.Rows("evidence"))
            {
                var doc = source;
                body.Children.Add(
                    Btn("打开原文   " + doc.S("title"), () => Source(doc.S("doc")), "link", "right"));
            }
            Window win = null;
            var actions = H(RightGap(Btn("评分依据", () => Detail(item.S("id")))),
                            item.B("canMeasure")
                                ? Btn("另记实测", () => Measure(item.S("key"), item.S("id")), "quiet", "add")
                                : null);
            win = Dialog("为什么先查这项", body, 675, 741, actions);
            win.Activated += delegate
            {
                if (win.IsVisible && rev != session.Revision)
                    win.Close();
            };
            Present(win);
            await Done();
        }
    }
}
