using System;
using System.Linq;
using System.Windows;
using System.Windows.Input;
using System.Windows.Controls;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private TextBlock liveDiscovery;
        private TextBox discoverySearch;
        private string discoveryKind = "全部", discoveryQuestion = "";
        private async Task ExampleDiscovery()
        {
            await CreateExample("discoveryExample");
            await Explore("全库发现");
        }
        private FrameworkElement TrailCard(J item, bool drill)
        {
            string kind = item.S("type");
            var top = Col("* a", RightGap(Text(item.S("title"), 17, Dark, true, true), 8),
                          Badge(kind, kind == "条件错开"   ? "blue"
                                      : kind == "时间相交" ? "gold"
                                                           : "jade"));
            var stack = V(Below(top, 12),
                          item.S("method") != "" ? Below(Text(item.S("method"), 12, Main, true), 9) : null,
                          Below(Copy(item.S("body"), 13.5, "#485879"), 15));
            var support = item.Obj("support");
            if (support.Count > 0)
                stack.Children.Add(Below(Copy(support.S("status") + "   ·   " + support.S("origins") +
                                              " 条来源链，同源引文合计一次。解释仍待核实，不计分。", 12, Main), 12));
            if (item.Obj("time").Count > 0)
                stack.Children.Add(Below(Schedule(item.Obj("time")), 12));
            if (item.Obj("study").Count > 0)
                stack.Children.Add(Below(StudySummary(item), 12));
            int i = 0;
            foreach (var anchor in item.Rows("anchors"))
            {
                var a = anchor;
                var step = Box(Num((++i).ToString(), 12, White), Main, 0, 12, Clear);
                step.Height = step.Width = 24;
                step.VerticalAlignment = VerticalAlignment.Top;
                ((TextBlock)step.Child).TextAlignment = TextAlignment.Center;
                string info = (a.S("sourceKey") == "" ? "" : a.S("sourceKey") + "   ") + a.S("role") +
                              "   ·   " + a.S("subject") +
                              (a.S("alignment") == "空白差异" ? "   ·   已还原原句空白" : "");
                var heading =
                    Col("* a", RightGap(Text(info, 13, Dark, true), 5), Text(a.S("date"), 11.5, Muted));
                var excerpt = V(Below(heading, 6), EvidenceQuote(a));
                var open =
                    Hit(Col("35 * 23", RightGap(step, 11), excerpt, AlignRight(Icon("arrow", 14, Muted))),
                        () => Source(a.S("doc"), 0, a.S("quote"), a.N("start")), 12, 10, Fade);
                open.ToolTip = "打开原文   ·   " + a.S("nature") + "   " + a.S("check") +
                               (a.B("localOnly") ? "   仅本地" : "");
                stack.Children.Add(open);
                if (a.S("next") != "")
                {
                    var line = Box(null, "#BCCAF8", 0, 1, Clear);
                    line.Width = 2;
                    line.Height = 28;
                    stack.Children.Add(Col("49 *", line,
                                           Text(a.S("next") == "语义近邻" ? "语义近邻，需核对所指"
                                                                          : "通过「" + a.S("next") + "」连接",
                                                12, Accent, true)));
                }
                else
                    stack.Children.Add(new Border { Height = 6 });
            }
            stack.Children.Add(
                MarginOf(Col("24 *", Icon("target", 16, Main), Copy(item.S("action"), 13, Main)), 0, 10));
            if (item.S("topic") != "")
                stack.Children.Add(MarginOf(H(Btn("查看组内 " + item.S("members") + " 段原文",
                                                  () => ThreadList(item.S("topic")), "main", "doc")),
                                            0, 16));
            else if (drill && item.Obj("study").Count == 0)
                stack.Children.Add(
                    MarginOf(Copy("这条联系尚未计分。点击引文可检查分类、时间和原件。", 12), 0, 10));
            return stack;
        }
        private async Task ThreadList(string label)
        {
            int offset = 0;
            bool more = true;
            string query = "";
            while (more)
            {
                more = false;
                var data = await session.Read("discovery", new { topic = label, q = query, offset = offset });
                var input = Input(query);
                Window dialog = null;
                Func<Task> search = () =>
                {
                    query = input.Text.Trim();
                    offset = 0;
                    more = true;
                    dialog.Close();
                    return Done();
                };
                input.MaxLength = 120;
                input.KeyDown += async (o, e) =>
                {
                    if (e.Key == Key.Enter)
                    {
                        e.Handled = true;
                        await search();
                    }
                };
                var stack = V(Below(Col("* a", RightGap(WithHint(input, "在这个主题内搜索"), 10),
                                        Btn("搜索", search, "", "search")),
                                    14),
                              Below(Copy("按资料日期排列，共 " + data.S("total") +
                                         " 段。相同主题只表示措辞相近，请检查时间、地点和条件。"),
                                    19));
                foreach (var row in data.Rows("rows"))
                {
                    var t = row;
                    var heading = Col("* a", RightGap(Text(t.S("title"), 13.5, Dark, true), 10),
                                      Text(t.S("date") + "   ·   " + t.S("check"), 12, Muted));
                    stack.Children.Add(
                        Below(Hit(V(Below(heading, 8), Copy(t.S("text"), 13, Dark)),
                                  () => Source(t.S("doc"), 0, t.S("text"), t.N("start")), 15, 12, Fade),
                              11));
                }
                var pager = data.B("ready") ? Pager(data,
                                                    n =>
                                                    {
                                                        offset = n;
                                                        more = true;
                                                        dialog.Close();
                                                        return Done();
                                                    })
                                            : null;
                dialog = Dialog("主题原文 · " + label, stack, 730, 708, pager as FrameworkElement);
                Present(dialog);
            }
        }
        private async Task ShowGroup(string label)
        {
            discoveryKind = label;
            discoveryQuestion = "";
            await JumpMind(0);
        }
        private async Task ScopeDetails(J scene)
        {
            var s = scene.Obj("stats");
            var coverage = scene.Obj("totals");
            var totals = scene.Obj("counts");
            var bars = V();
            foreach (var bar in scene.Rows("bars"))
            {
                var value = bar.D("percent");
                bars.Children.Add(
                    Below(Col("118 * 155", Text(bar.S("label"), 13, Dark, true), ScaleBar(value, value, Main),
                              AlignRight(Num(bar.S("detail"), 13, Muted, false))),
                          11));
            }
            var header = Col("* * *", CountLabel(totals.S("docs"), "已扫描原文"),
                             CountLabel(totals.S("grouped"), "归入高频主题"),
                             CountLabel(totals.S("ungrouped"), "未归组且无路径"));
            var details = V(Below(Copy(scene.S("summary"), 13, Dark)),
                            Below(Copy(scene.S("comparison"), 13, Dark)), Copy(scene.S("caveat")));
            var explain = new Expander { Header = "段落去重、比较范围和未展开的关系",
                                         Content = MarginOf(details, 12, 12, 2, 7), FontSize = 13,
                                         Foreground = Ink(Main) };
            var counts = coverage.S("chains") + " 条来源链可送读，因仅本地暂缓 " + coverage.S("withheld") +
                         " 份，跳过 " + coverage.S("copies") + " 个重复段落。" +
                         (coverage.N("short") > 0 ? coverage.S("short") + " 份含脱敏后过短的正文。" : "") +
                         "主动配对按段去重，排除交错抽查。整组共同引用要求同一条研判引用全部配对原文。" +
                         "旧批次没有配对记录时仅计入已复核。可在原文中按段查看。";
            var content =
                V(Heading("服务端本地分析"), Below(Box(header, Fade, 17, 11, Clear), 11),
                  Below(Copy(s.S("lexical") + " 组原文接点、" + s.S("objects") + " 对同一对象和 " +
                                 s.S("semantic") + " 组语义呼应，共形成 " + s.S("routes") + " 条多步路径。",
                             13, Dark),
                        10),
                  Below(explain, 18), Below(Rule(), 18), Heading("模型送读与引用"), bars,
                  Below(Copy(counts, 12.5), 10), Below(Copy(scene.Obj("review").S("message"), 13, Dark), 15),
                  Note("相似度仅用于找线索。送读不代表找全了关联，引文吻合也不代表推断成立。未确认的联系不会" +
                       "改变家庭评分。"));
            Inspect("分析范围与边界", content, 660, 665);
            await Done();
        }
        private FrameworkElement FacetLabel(J term)
        {
            return Box(
                V(Below(Text(term.S("concept") + "    ·    通读第 " + term.S("batch") + " 批", 13, Dark, true,
                             true),
                        6),
                  Copy(term.S("quote")),
                  term.S("condition") != "" ? MarginOf(Copy("条件   " + term.S("condition")), 0, 5) : null,
                  term.S("probe") != ""
                      ? MarginOf(Copy("模型建议检索   " + term.S("probe") + "   ·   仅用于配对", 12, Main), 0,
                                 7)
                      : null),
                Fade, 14, 9, Clear);
        }
        private async Task Delivery(string id, int offset)
        {
            bool again = true;
            while (again)
            {
                again = false;
                var data = await session.Read("discovery", new { doc = id, traceOffset = offset });
                var trace = data.Obj("sourceStatus");
                var stack = V(Below(Text(data.S("source"), 17, Dark, true, true)),
                              Below(Copy("按可送读段落列出。批次序号根据当前有效记录排列，显示首次通读和最近" +
                                         "一次复核。点击段落可定位原文。"),
                                    17));
                if (trace.N("eligible") == 0)
                    stack.Children.Add(
                        Note(trace.S("why") == "" ? "资料已变化，请稍后重新打开。" : trace.S("why")));
                foreach (var row in trace.Rows("details"))
                {
                    var item = row;
                    string first = item.N("map") == 0
                                       ? "尚未送读"
                                       : "通读第 " + item.S("map") + " 批   " + item.S("firstDate");
                    string second = item.N("cross") == 0
                                        ? "未跨批复核"
                                        : "最近复核第 " + item.S("cross") + " 批   " + item.S("crossDate");
                    var head = Col(
                        "a * a",
                        RightGap(Badge("第 " + item.S("index") + " 段", item.N("map") > 0 ? "blue" : "grey"),
                                 13),
                        Copy(first + "     /     " + second, 12, Muted),
                        item.B("cited") ? Badge("有引文", "jade") : null);
                    stack.Children.Add(Below(head, 7));
                    var excerpt =
                        Hit(Col("* 21", Copy(item.S("text"), 13, Dark), AlignRight(Icon("arrow", 14, Main))),
                            () => Source(id, 0, item.S("quote"), item.N("start")), 13, 10, Fade);
                    stack.Children.Add(Below(excerpt, 8));
                    foreach (var term in item.Rows("facets"))
                        stack.Children.Add(Below(FacetLabel(term), 8));
                    if (item.S("pairingNote") != "")
                        stack.Children.Add(Below(Copy(item.S("pairingNote"), 12), 8));
                    foreach (var match in item.Rows("matches"))
                    {
                        var peer = match;
                        var label = "复核第 " + peer.S("batch") + " 批   ·   " + peer.S("reason") + "   ·   " +
                                    peer.S("status");
                        var target = V(Below(Copy(label, 12, peer.B("cited") ? Main : Muted), 4),
                                       Below(Copy(peer.S("explanation"), 12), 5),
                                       Copy("查看原文   " + peer.S("title"), 13, Main));
                        stack.Children.Add(Below(
                            Hit(Col("* 21", RightGap(target), AlignRight(Icon("arrow", 15, Main))),
                                () => Source(peer.S("doc"), 0, peer.S("quote"), peer.N("start")), 12, 10, Fade),
                            6));
                    }
                    if (item.N("more") > 0)
                        stack.Children.Add(Below(Copy("另有 " + item.S("more") + " 条配对未展开。")));
                    stack.Children.Add(new Border { Height = 11 });
                }
                Window dialog = null;
                var pager = trace.Count > 0 ? Pager(trace,
                                                    n =>
                                                    {
                                                        offset = n;
                                                        again = true;
                                                        dialog.Close();
                                                        return Done();
                                                    })
                                            : null;
                dialog = Dialog("逐段送读记录", stack, 750, 694, pager as FrameworkElement);
                Present(dialog);
            }
        }
        private async Task SourceRelations(string id)
        {
            int offset = 0;
            bool repeat = true;
            while (repeat)
            {
                repeat = false;
                var scene = await session.Read("discovery", new { doc = id, offset = offset });
                var stack = V(Below(Text(scene.S("source"), 17, Dark, true, true)));
                if (!scene.B("ready"))
                    stack.Children.Add(Note(scene.S("stage") + "，稍后重新打开此页。"));
                else
                {
                    var trace = scene.Obj("sourceStatus");
                    if (trace.N("eligible") > 0)
                    {
                        var title = "已送读 " + trace.S("delivered") + " / " + trace.S("eligible") +
                                    " 段   ·   复核 " + trace.S("reviewed") + " 段   ·   " +
                                    (trace.B("cited") ? "已被研判引用" : "暂无研判引文");
                        stack.Children.Add(Below(Col("* a", RightGap(Copy(title, 13, Main), 10),
                                                     Btn("按段查看", () => Delivery(id, 0), "", "doc")),
                                                 16));
                        foreach (var term in trace.Rows("facets").Take(2))
                        {
                            stack.Children.Add(Below(FacetLabel(term)));
                        }
                    }
                    else
                    {
                        stack.Children.Add(Below(Copy(trace.S("why"))));
                        if (trace.S("representative") != "")
                            stack.Children.Add(
                                Below(H(Btn("查看对应原文", () => Source(trace.S("representative")), "link"))));
                    }
                    foreach (var t in scene.Rows("rows"))
                        stack.Children.Add(Below(Box(TrailCard(t, false)), 13));
                    if (!scene.Rows("rows").Any())
                        stack.Children.Add(Below(Copy("当前没有通过筛选的关联。")));
                    if (scene.Rows("nearest").Any())
                    {
                        stack.Children.Add(MarginOf(
                            Heading("语义相近的原文", null, "按段落展示最接近的可比来源。相似度不代表可信度。"),
                            0, 16));
                        foreach (var row in scene.Rows("nearest"))
                        {
                            var n = row;
                            var link =
                                V(Below(Text(n.S("subject"), 13, Main, true), 6),
                                  Below(Copy(n.S("quote"), 13, Dark), 8),
                                  Text(n.S("relation") + "   ·   余弦相似度 " + n.S("similarity"), 12, Muted));
                            stack.Children.Add(
                                Below(Hit(link, () => Source(n.S("doc"), 0, n.S("quote")), 13, 12, Fade), 7));
                        }
                    }
                }
                Window dialog = null;
                var pager = scene.B("ready") ? Pager(scene,
                                                     n =>
                                                     {
                                                         offset = n;
                                                         repeat = true;
                                                         dialog.Close();
                                                         return Done();
                                                     })
                                             : null;
                if (pager != null)
                    stack.Children.Add(pager);
                dialog = Dialog("与这份资料有关", stack, 710, 722);
                Present(dialog);
            }
        }

        private static string CoverageCopy(J c)
        {
            var work = c.Obj("work");
            var scope = work.Count == 0 ? ""
                        : c.B("planReused")
                            ? "本次复用已有跨批计划，没有重新比较概念。"
                            : "三路概念比较共 " + work.S("pairs") + " 对，新算 " + work.S("computed") +
                                  " 对，复用 " + work.S("reused") + " 对。新编码 " + work.S("encoded") +
                                  " / " + work.S("terms") + " 个词。";
            return "已送读 " + c.S("delivered") + " / " + c.S("segments") + " 段，涵盖 " + c.S("docs") + " / " +
                   c.S("eligible") + " 份资料的全部可送段落。" + c.S("annotated") + " 段带有概念引文，" +
                   c.S("reviewed") + " 段参与过跨批复核，" + c.S("cited") + " 份原文被研判结果引用。" + scope +
                   c.S("problem");
        }
        private static TextBlock CenterPage(string text)
        {
            var label = Text(text, 12, Muted);
            label.TextAlignment = TextAlignment.Center;
            return label;
        }
        private async Task<FrameworkElement> Discover()
        {
            var data = await session.Read(
                "discovery", new { kind = discoveryKind, q = discoveryQuestion, offset = pageOffset });
            if (!data.B("ready"))
            {
                var error = data.Obj("status").S("error");
                liveDiscovery = Text(data.S("stage") + "  " + data.S("at"), 19, Dark, true);
                var pending =
                    V(Below(liveDiscovery),
                      Below(Copy(error != ""
                                     ? error
                                     : "正在核对 " + data.S("active") +
                                           " 份有效资料。可以先查看其他页面，结果就绪后这里会自动刷新。"),
                            18),
                      H(RightGap(Btn("刷新", () => JumpMind(0), "", "refresh")),
                        error != "" ? Btn("重试分析", () => Changed("retryMemory", new {}), "main") : null));
                return Box(pending, White, 26);
            }
            var counts = data.Obj("counts");
            var stats = data.Obj("stats");
            var review = data.Obj("review");
            var scope =
                Col("* * 1.25* * a", CountLabel(counts.S("docs"), "已扫描原文"),
                    CountLabel(counts.S("segments"), "去重段落"), CountLabel(counts.S("pairs"), "语义比较对数"),
                    CountLabel(counts.S("delivery"), "模型已送读段落"),
                    Btn("分析范围", () => ScopeDetails(data), "link", "doc"));
            var metrics = Box(scope, White, 0, 13);
            metrics.Padding = Pad(21, 15);
            var items = data.Rows("labels").ToArray();
            var kind = Pick(items.Select(x => x.S("label") + "    " + x.S("count")));
            kind.SelectedIndex = Math.Max(0, Array.FindIndex(items, t => t.S("label") == discoveryKind));
            var query = Input(discoveryQuestion);
            query.MaxLength = 120;
            query.ToolTip = "按原文、标题或接点找联系，回车搜索";
            Func<Task> go = async () =>
            {
                discoveryQuestion = query.Text.Trim();
                await JumpMind(0);
            };
            query.KeyDown += async (o, e) =>
            {
                if (e.Key != Key.Enter)
                    return;
                e.Handled = true;
                try
                {
                    await go();
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            kind.SelectionChanged += async (o, e) =>
            {
                if (kind.SelectedIndex < 0)
                    return;
                try
                {
                    discoveryKind = items[kind.SelectedIndex].S("label");
                    await go();
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            discoverySearch = query;
            var search = Col("* a", WithHint(query, "搜索原文或接点"), Square("search", "查询原文或接点", go));
            var list =
                V(Below(Col("* 62", RightGap(kind, 7), Btn("重置", () => ShowGroup("全部"), "quiet")), 10),
                  Below(search, 9));
            var hits = V();
            var viewport = Scroller(hits);
            viewport.MaxHeight = Math.Max(218, ActualHeight - 495);
            viewport.Loaded += delegate
            {
                var root = Window.GetWindow(viewport);
                if (root == null)
                    return;
                SizeChangedEventHandler resize = delegate
                {
                    viewport.MaxHeight = Math.Max(218, root.ActualHeight - 495);
                };
                root.SizeChanged += resize;
                viewport.Unloaded += delegate
                {
                    root.SizeChanged -= resize;
                };
            };
            list.Children.Add(viewport);
            var detail = new ContentControl { HorizontalContentAlignment = HorizontalAlignment.Stretch };
            var buttons = new System.Collections.Generic.List<Button>();
            Action<J, Button> choose = (entry, btn) =>
            {
                foreach (var b in buttons)
                    b.Background = Ink(b == btn ? Pale : Clear);
                if (entry.B("loose"))
                {
                    detail.Content =
                        V(Heading(entry.S("title")), Below(Copy(entry.S("body"), 14, Dark), 18),
                          Below(Note(entry.S("progress")), 18),
                          H(RightGap(Btn("送读与关联详情", () => SourceRelations(entry.S("id")), "main")),
                            Btn("打开原文", () => Source(entry.S("id")))));
                }
                else
                    detail.Content = TrailCard(entry, true);
            };
            foreach (var r in data.Rows("rows"))
            {
                var entry = r;
                var title = Text(entry.S("title"), 13.5, Dark, true);
                title.ToolTip = entry.S("title");
                var subtitle = entry.B("loose") ? entry.S("body") : entry.S("caption");
                Button btn = null;
                var hint =
                    Below(Col("* a", Text(entry.S("type"), 12, entry.S("type") == "时间相交" ? Gold : Muted),
                              entry.B("loose")
                                  ? null
                                  : Text(entry.S("topic") != "" ? entry.S("members") + " 段"
                                                                : entry.Rows("anchors").Count() + " 处原文",
                                         11.5, Muted)),
                          6);
                btn = Hit(V(hint, title, MarginOf(Text(subtitle, 12, Muted), 0, 6)),
                          () =>
                          {
                              choose(entry, btn);
                              return Done();
                          },
                          12, 11);
                hits.Children.Add(Below(btn, 4));
                buttons.Add(btn);
            }
            if (buttons.Any())
                choose(data.Rows("rows").First(), buttons[0]);
            else
                detail.Content = V(Below(Text("暂时没有符合条件的联系", 17, Dark, true)),
                                   Below(Copy("可查看暂未连接的资料，或清除筛选后再试。")),
                                   H(Btn("查看暂未连接",
                                         async () =>
                                         {
                                             discoveryKind = "暂未连接";
                                             discoveryQuestion = "";
                                             await JumpMind(0);
                                         },
                                         "link")));
            if ((data.N("prev") >= 0 || data.N("next") >= 0))
            {
                var prev = Square("left", "上一页", () => JumpMind(data.N("prev")));
                var next = Square("right", "下一页", () => JumpMind(data.N("next")));
                prev.IsEnabled = data.N("prev") >= 0;
                next.IsEnabled = data.N("next") >= 0;
                list.Children.Add(MarginOf(
                    Col("a * a", prev,
                        CenterPage(data.S("from") + "–" + data.S("to") + "  /  " + data.S("total")), next),
                    0, 8));
            }
            var catalog = Box(list, White, 14, 14);
            catalog.VerticalAlignment = VerticalAlignment.Top;
            var body = Box(detail, White, 20, 14);
            body.VerticalAlignment = VerticalAlignment.Top;
            var c = review.Obj("coverage");
            var footnote = c.Count == 0
                               ? stats.S("routes") + " 条多步路径   ·   " + stats.S("direct") + " 组直接联系"
                               : c.S("phase") + "   ·   已送读 " + c.S("delivered") + " / " + c.S("segments") +
                                     " 段   ·   " + c.S("pending") + " 批待运行";
            var active = review.S("status") == "选取证据" || review.S("status") == "研判中";
            var message = active ? review.S("message") : footnote;
            liveDiscovery = Text(message, 13, Muted);
            var actions =
                active
                    ? (FrameworkElement)Btn("停止本轮", () => Changed("research", new { action = "stop" }),
                                            "warn")
                    : H(stats.N("topics") > 0
                            ? RightGap(Btn(counts.S("topics") + " 个高频主题", () => ShowGroup("高频主题"),
                                           discoveryKind == "高频主题" ? "on" : "link"),
                                       5)
                            : null,
                        stats.N("ungrouped") > 0 ? RightGap(Btn(counts.S("ungrouped") + " 份未归组且无路径",
                                                                () => ShowGroup("未归组且无路径"), "quiet"),
                                                            5)
                                                 : null,
                        data.N("active") == 10000 && context.Obj("current").B("demo")
                            ? null
                            : Btn("万条虚构案例", ExampleDiscovery, "link", "cube"));
            var strip = Col("* a", RightGap(liveDiscovery), actions);
            var note = data.Obj("status").S("error");
            return V(metrics, MarginOf(strip, 3, 9, 0, 10), note != "" ? Below(Note(note, "gold")) : null,
                     Col("1.05* 2*", RightGap(catalog, 16), body));
        }
    }
}
