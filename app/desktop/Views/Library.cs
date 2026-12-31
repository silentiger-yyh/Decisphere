using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private bool semantic = true;
        private async Task ShowLibrary(J conditions, int offset = 0)
        {
            filters = conditions;
            pageOffset = offset;
            await Navigate("library");
        }
        private async Task<FrameworkElement> Library()
        {
            var d = await session.Read("library",
                                       new { filters = filters, offset = pageOffset, semantic = semantic });
            var f = d.Obj("filters");
            var input = Input(f.S("q"));
            input.ToolTip = "试试“晚班回家能进去吗”或小区名称";
            var option = Check("语义检索", semantic);
            var filter = Pick(d.Strings("tabs"), f.S("filter"));
            var saved = Choices(d.Rows("saved"), "", "常用筛选");
            Func<Task> search = async () =>
            {
                f["q"] = input.Text;
                f["filter"] = filter.Text;
                semantic = option.IsChecked == true;
                await ShowLibrary(f);
            };
            input.KeyDown += async (o, e) =>
            {
                if (e.Key == Key.Enter)
                {
                    e.Handled = true;
                    try
                    {
                        await search();
                    }
                    catch (Exception ex)
                    {
                        Report(ex);
                    }
                }
            };
            var find = Btn("搜索", search, "main", "search");
            var searchBox =
                Col("* a 129 a a", RightGap(WithHint(input, "搜索原文、地点、标签，或输入你关心的问题"), 15),
                    RightGap(option, 14), RightGap(filter, 9), RightGap(find, 8),
                    Btn("筛选", () => FilterDialog(d), "", "family"));
            var savedBar = H(RightGap(Btn("集中核实", () => Review(), "link")),
                             RightGap(Btn("保存筛选", () => SaveSearch(f), "link")),
                             Btn("历史原文", () => EditionSearch(input.Text), "quiet", "history"),
                             Btn("重置",
                                 async () =>
                                 {
                                     semantic = true;
                                     await ShowLibrary(new J());
                                 },
                                 "quiet"));
            saved.SelectionChanged += async (o, e) =>
            {
                var id = Selected(saved);
                if (id == "")
                    return;
                try
                {
                    await ShowLibrary(d.Rows("saved").First(v => v.S("id") == id).Obj("conditions"));
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            var hints = new[] { f.S("source"),  f.S("tag"),   f.S("manual"), f.S("nat"),
                                f.S("channel"), f.S("month"), f.S("from"),   f.S("to") }
                            .Where(t => t != "");
            var summary = Text(d.S("count") + "    " + String.Join(" · ", hints), 12, Muted);
            var status = MarginOf(Col("* 154 a", summary, RightGap(saved), savedBar), 1, 13, 0, 13);
            var results = V();
            foreach (var row in d.Rows("rows"))
            {
                var item = row;
                var thumb =
                    Box(Icon(item.S("nature") == "体验" ? "loc" : "doc", 21, item.B("active") ? Accent : Muted),
                        item.B("active") ? Pale : Fade, 10, 10, Clear);
                thumb.VerticalAlignment = VerticalAlignment.Top;
                var head = Col("* a a", RightGap(Text(item.S("title"), 15, Dark, true)),
                               RightGap(Badge(item.S("status"), item.B("due")                 ? "rust"
                                                                : item.S("check") == "已核实" ? "jade"
                                                                                              : "grey")),
                               Text(item.S("date"), 12, Muted));
                var meta = new[] { item.S("source"), item.S("nature"), item.S("targets"),
                                   String.Join("  ·  ", item.Strings("tags")), item.S("reasons") }
                               .Where(x => x != "");
                var details = V(Below(head, 7), Below(Text(item.S("preview"), 13, Muted), 8),
                                Text(String.Join("     /     ", meta), 12, item.B("active") ? Main : Light));
                var line =
                    Hit(Col("60 * 27", RightGap(thumb, 17), details, AlignRight(Icon("right", 14, Muted))),
                        () => Source(item.S("id")), 20, 17, White);
                results.Children.Add(Below(Box(line, White, 0, 11), 10));
            }
            if (!d.Rows("rows").Any())
            {
                results.Children.Add(Box(V(Heading("没有符合条件的资料"),
                                           Below(Copy("可修改检索词、检查时间范围，或查找曾经修订过的原文。")),
                                           H(RightGap(Btn("清除筛选", () => ShowLibrary(new J()))),
                                             Btn("查询历史", () => EditionSearch(input.Text))))));
            }
            var pager = Pager(d, n => ShowLibrary(filters, n));
            if (pager != null)
                results.Children.Add(pager);
            var layout = V(Box(searchBox, White, 15), status);
            if (d.Rows("web").Any())
                layout.Children.Add(Below(AlignRight(Btn("网页跟踪", () => Watches(d), "link", "globe"))));
            layout.Children.Add(results);
            return layout;
        }
        private async Task FilterDialog(J d)
        {
            var f = d.Obj("filters");
            var on = Pick(new[] { "", "有效", "无效" }, f.S("manual"));
            var nat = Pick(new[] { "" }.Concat(d.Strings("natures")), f.S("nat"));
            var tag = Pick(new[] { "" }.Concat(d.Strings("tags")), f.S("tag"), true);
            var src = Pick(new[] { "" }.Concat(d.Strings("places")), f.S("source"), true);
            var obj = Choices(d.Rows("entities"), f.S("target"), "所有关联对象");
            var field = Choices(d.Rows("fields"), f.S("metric"), "所有指标");
            var channel = Pick(new[] { "" }.Concat(d.Strings("sources")), f.S("channel"));
            var basis = Pick(new[] { "收集日", "发生日" }, f.S("basis"));
            var month = Choices(d.Rows("months"), f.S("month"), "不限月份");
            var from = Input(f.S("from"));
            var to = Input(f.S("to"));
            var body = V(Col("* *", RightGap(Field("手动有效性", on)), Field("内容性质", nat)),
                         Col("* *", RightGap(Field("自定义标签", tag)), Field("资料渠道", channel)),
                         Field("来源", src),
                         Col("* *", RightGap(Field("对象及其下级", obj)), Field("关联指标", field)),
                         Col("* *", RightGap(Field("时间口径", basis)), Field("月份", month)),
                         Col("* *", RightGap(Field("自 YYYY-MM-DD", from)), Field("至 YYYY-MM-DD", to)));
            if (await Form("筛选资料", body, "应用筛选",
                           () =>
                           {
                               f["manual"] = on.Text;
                               f["nat"] = nat.Text;
                               f["tag"] = tag.Text;
                               f["channel"] = channel.Text;
                               f["source"] = src.Text;
                               f["target"] = Selected(obj);
                               f["metric"] = Selected(field);
                               f["basis"] = basis.Text;
                               f["month"] = Selected(month);
                               f["from"] = from.Text;
                               f["to"] = to.Text;
                               return ShowLibrary(f);
                           },
                           591, 635))
                scroll.ScrollToTop();
        }
        private async Task SaveSearch(J f)
        {
            var field = Input();
            await SaveForm("保存当前筛选", Field("名称", field, "保存筛选条件，新资料也会参与检索。"), "保存",
                           "searchChange", () => new { action = "save", name = field.Text, conditions = f },
                           490, 302);
        }
        private async Task EditionSearch(string initial, int first = 0)
        {
            var page = await session.Read("editions", new { q = initial, cursor = first });
            var input = Input(initial);
            var body = V();
            Window win = null;
            body.Children.Add(Below(Col("* a", RightGap(input),
                                        Btn("查找",
                                            async () =>
                                            {
                                                win.Close();
                                                await EditionSearch(input.Text);
                                            },
                                            "main", "search"))));
            foreach (var x in page.Rows("results"))
            {
                var entry = x;
                var summary = V(Below(Text(x.S("title"), 14, Dark, true), 6), Below(Copy(x.S("preview")), 6),
                                Text("版本 " + x.S("rev") + "   ·   " + x.S("action"), 12, Main));
                body.Children.Add(
                    Below(Hit(summary, () => Source(entry.S("id"), entry.N("rev")), 15, 14, Paper)));
            }
            if (!page.Rows("results").Any())
                body.Children.Add(Copy("未找到匹配的原件或版本。"));
            if (page.N("next") != 0)
                body.Children.Add(Btn("下一页", async () =>
                                                {
                                                    win.Close();
                                                    await EditionSearch(initial, page.N("next"));
                                                }));
            win = Dialog("查找历史原文", body, 700, 742);
            Present(win);
        }
        private async Task Watches(J d)
        {
            var body = V(Below(
                Copy("自动检查仅在独立服务运行时执行，每 24 小时检查一次。网页没有变化不会延长有效期。")));
            Window win = null;
            foreach (var feed in d.Rows("web"))
            {
                var r = feed;
                var box =
                    V(Below(Text(r.S("name"), 14, Dark, true), 5), Below(Copy(r.S("url"))),
                      Below(Copy(r.S("status"))),
                      H(RightGap(Btn("立即检查",
                                     async () =>
                                     {
                                         await Changed("checkPage", new { id = r.S("id") });
                                         win.Close();
                                     })),
                        Btn(r.B("enabled") ? "暂停" : "开启跟踪",
                            async () =>
                            {
                                await Changed("watch", new { feed = r.S("id"), enabled = !r.B("enabled") });
                                win.Close();
                            })));
                body.Children.Add(Below(Box(box)));
            }
            win = Dialog("网页跟踪", body, 626, 615);
            Present(win);
            await Done();
        }
    }
}
