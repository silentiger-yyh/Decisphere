using System;
using System.Windows;
using System.Windows.Controls;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private async Task<FrameworkElement> Compare(object input = null)
        {
            var d = await session.Read("experiment", input == null ? (object) new { mode = mode }
                                                                   : new { mode = mode, scenario = input });
            var saved = Choices(d.Rows("saved"), d.S("id"), "当前家庭规则");
            saved.MinWidth = 207;
            var presets =
                Col("* 246 a", Text("修改条件，观察候选顺序与拦截变化", 16, Dark, true), RightGap(saved),
                    Btn("载入",
                        async () =>
                        {
                            content.Content = MarginOf(
                                await Compare(Selected(saved) == "" ? null : new { id = Selected(saved) }), 29,
                                0, 25, 30);
                        },
                        "", "history"));
            var captions = V(Heading("试算条件", null, "临时调整硬门槛和相对权重。留空移除限制。"));
            captions.Children.Add(Below(
                Col("* 85 73", Text("规则", 12, Muted), Text("硬门槛", 12, Muted), Text("权重", 12, Muted)),
                10));
            var rules = new List<Func<object>>();
            foreach (var f in d.Rows("metrics"))
            {
                var r = f;
                var limit = Input(r.S("limit"));
                var weight = Input(r.S("weight"));
                var title = V(Below(Text(r.S("label"), 13, Dark, true), 3),
                              Text(r.S("unit") + "   " + r.S("direction"), 11, Muted));
                captions.Children.Add(
                    Below(Col("* 85 73", RightGap(title, 7), RightGap(limit, 8), weight), 10));
                rules.Add(() => new { key = r.S("key"), limit = limit.Text, weight = weight.Text });
            }
            var plans = new List<Func<string>>();
            if (d.Rows("plans").Any())
                captions.Children.Add(MarginOf(Text("假设规划已兑现", 13, Dark, true), 0, 11, 0, 8));
            foreach (var p in d.Rows("plans"))
            {
                var plan = p;
                var yes = Check(plan.S("name"), plan.B("active"));
                captions.Children.Add(yes);
                plans.Add(() => yes.IsChecked == true ? plan.S("id") : "");
            }
            var paused = Check("纳入暂放对象", d.B("paused"));
            captions.Children.Add(paused);
            var date = Input(d.S("date"));
            var name = Input(d.S("name"));
            Func<object> request = () => new { id = d.S("id"),
                                               level = d.S("level"),
                                               rules = rules.Select(fn => fn()).ToArray(),
                                               plans = plans.Select(fn => fn()).Where(s => s != "").ToArray(),
                                               asOf = date.Text,
                                               includePaused = paused.IsChecked == true,
                                               name = name.Text };
            var calculate = Btn("重新试算",
                                async () =>
                                {
                                    var next = await Compare(request());
                                    content.Content = MarginOf(next, 29, 0, 25, 30);
                                    scroll.ScrollToTop();
                                },
                                "main", "compare");
            var reboot = Btn("重置", () => Navigate("compare"), "quiet", "refresh");
            captions.Children.Add(MarginOf(Col("* a", RightGap(calculate), reboot), 0, 14, 0, 15));
            var more = V(Field("试算日期 · 默认今天", date), Field("情景名称", name),
                         Btn("保存这组情景", () => Changed("saveScenario", request())));
            captions.Children.Add(new Expander { Header = "指定日期或保存情景", Content = MarginOf(more, 0, 14),
                                                 Foreground = Ink(Main) });
            var board = V();
            var hero =
                Box(V(Below(Text(d.B("hasTrial") ? "试算后领先" : "当前领先", 13, Main, true), 7),
                      Below(Text(d.S("after"), 22, Dark, true), 6),
                      d.B("hasTrial")
                          ? Below(Copy("原结果   " + d.S("before") +
                                       (d.B("changed") ? "   ·   领先对象有变化" : "   ·   领先对象未变")),
                                  7)
                          : null,
                      Copy(d.S("explanation"), 13, Dark)),
                    Pale, 19, 12, Clear);
            board.Children.Add(Below(hero, 14));
            var table = V(Heading("前后对照", Badge(d.S("basis"), "jade")),
                          Below(Col("1.55* * * 1.2*", Text("对象", 12, Muted), Text("原分数", 12, Muted),
                                    Text("试算分", 12, Muted), Text("变化", 12, Muted)),
                                8));
            foreach (var r in d.Rows("rows"))
            {
                var entry = r;
                var summary = V(Below(Text(r.S("name"), 13, Dark, true), 4), Text(r.S("verdict"), 12, Muted));
                table.Children.Add(Rule());
                var contentRow = Col("1.55* * * 1.2*", RightGap(summary), Num(r.S("before"), 14, Muted, false),
                                     Num(r.S("score"), 15, Main), Copy(r.S("change"), 12, Dark));
                table.Children.Add(Hit(contentRow, () => Detail(entry.S("id"), input), 0, 12));
            }
            board.Children.Add(Below(Box(table, White, 19), 15));
            if (d.S("threshold") != "")
                board.Children.Add(
                    Below(Box(V(Heading(d.S("threshold")), Copy(d.S("effect"), 13, Dark)), White, 17)));
            board.Children.Add(Copy(d.S("summary") + " 此页面的变化不会修改家庭规则。", 12));
            var form = Box(captions, White, 20);
            form.VerticalAlignment = VerticalAlignment.Top;
            return V(Below(presets, 18), Col("378 *", RightGap(form, 17), board));
        }
    }
}
