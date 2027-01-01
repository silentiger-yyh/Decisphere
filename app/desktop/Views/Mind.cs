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
        private string objectQuery = "", relationType = "";
        private async Task JumpMind(int offset)
        {
            pageOffset = offset;
            await Navigate("mind");
        }
        private async Task<FrameworkElement> Mind()
        {
            var d = exploreTab == "三维关系" || exploreTab == "全库发现" || exploreTab == "假设验证"
                        ? new J()
                        : await session.Read("insights", new { offset = pageOffset, tab = exploreTab,
                                                               q = objectQuery, type = relationType });
            var tabs = H();
            foreach (var key in new[] { "总览", "全库发现", "假设验证", "三维关系", "指标", "对象" })
            {
                var k = key;
                tabs.Children.Add(
                    RightGap(Btn(key, () => Explore(k, focus), exploreTab == key ? "on" : "off"), 5));
            }
            var header = Col("a * a", tabs, null, Btn("分批研判", Research, "", "spark"));
            FrameworkElement page;
            if (exploreTab == "三维关系")
                page = await Graph();
            else if (exploreTab == "全库发现")
                page = await Discover();
            else if (exploreTab == "假设验证")
                page = await Hypotheses();
            else if (exploreTab == "指标")
                page = Indicators(d);
            else if (exploreTab == "对象")
                page = Objects(d);
            else
                page = Findings(d);
            return V(Below(header, 14), page);
        }

        private FrameworkElement Findings(J d)
        {
            var status = d.Obj("status");
            var links = V(Heading("资料之间的联系", Btn("三维关系", () => Explore("三维关系"), "link", "cube"),
                                  d.S("context")));
            var kinds = Pick(new[] { "所有联系" }.Concat(d.Rows("brief").Select(x => x.S("type"))),
                             relationType == "" ? "所有联系" : relationType);
            kinds.SelectionChanged += async (o, e) =>
            {
                try
                {
                    relationType = kinds.SelectedIndex == 0 ? "" : (string)kinds.SelectedItem;
                    await JumpMind(0);
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            if (d.Rows("brief").Any())
                links.Children.Add(
                    Below(Col("178 *", kinds, AlignRight(Text("共 " + d.S("total") + " 条", 12, Muted))), 12));
            foreach (var r in d.Rows("links"))
            {
                var link = r;
                var top = Col("* a", RightGap(Text(link.S("title"), 15, Dark, true)),
                              Badge(link.S("type"), link.S("type") == "冲突"       ? "rust"
                                                    : link.S("type") == "语义主题" ? "blue"
                                                                                   : "jade"));
                var action = Text(link.S("references") + " 处引文   →", 12, Accent, true);
                var content = V(Below(top, 9), Below(Copy(link.S("body"), 13, Dark), 12),
                                Col("* a", RightGap(Text(link.S("action"), 12, Muted)), action));
                links.Children.Add(Below(Box(Hit(content, () => Finding(link), 18, 16), White, 0, 10), 12));
            }
            if (!d.Rows("links").Any())
                links.Children.Add(
                    Note("还没有足够依据将材料连起来。可加入同一对象在不同时间、不同来源中的描述。"));
            var page = Pager(d, JumpMind);
            if (page != null)
                links.Children.Add(page);
            var ideas = V(Heading("待审查的新指标", Btn("全部", () => Explore("指标"), "link", "right")));
            var list = d.Rows("ideas");
            foreach (var row in list)
            {
                var item = row;
                var m = item.Obj("metric");
                var label = Col("* a", Text(m.S("label"), 13.5, Dark, true),
                                Badge(item.S("stage"), item.B("trial") ? "jade" : "grey"));
                var desc = V(Below(label, 6),
                             Text(item.S("range") + "   ·   " + item.S("origins") + " 条来源链", 12, Muted));
                ideas.Children.Add(Rule());
                ideas.Children.Add(Hit(desc, () => Indicator(item), 0, 13));
            }
            if (!list.Any())
                ideas.Children.Add(Copy("等待不同对象提供同口径的可测读数。"));
            var explanation =
                Box(V(Below(H(RightGap(Icon("mind", 20, Accent)), Text("语义主题与研判", 15, Main, true)), 10),
                      Below(Copy(d.S("reach"), 13, Dark)), Copy(status.S("message")),
                      MarginOf(H(Btn("查看全库分析范围", () => Explore("全库发现"), "link", "go")), 0, 9)),
                    Pale, 17, 12, Clear);
            var inquiry = Hit(V(Below(Text("假设验证", 15, Main, true), 6),
                               Copy("从未引用的资料找反例，查看新指标能否在另一组对象上复现。", 13, Dark)),
                               () => Explore("假设验证"), 17, 15, Pale);
            var side = V(Below(Box(inquiry, Pale, 0, 12, Clear), 15), Below(Box(ideas), 15), Below(explanation, 15));
            if (d.Rows("gaps").Any())
            {
                side.Children.Add(Box(
                    V(Heading("仍待关联"),
                      Below(Copy(d.S("unassigned") + " 份资料暂时无法定位到明确对象。仍可搜索和追溯。")),
                      Btn("查看未关联资料", () => ShowLibrary(new J { { "filter", "未关联" } }), "link"),
                      d.N("recheck") == 0
                          ? null
                          : Btn("重新分析旧资料",
                                async () =>
                                {
                                    if (!Confirm("后端将重新识别 " + d.S("recheck") +
                                                 (" 份没有归属、观测或 AI " +
                                                  "记录的有效正文。全程使用离线规则，保留历史版本。继续吗？")))
                                        return;
                                    await Changed("rebuild", new {});
                                }))));
            }
            return Col("2* *", RightGap(links, 17), side);
        }
        private async Task Finding(J link)
        {
            var body =
                V(Below(H(RightGap(Badge(link.S("type"), "jade")), Text(link.S("names"), 12, Muted))),
                  Below(Text(link.S("title"), 19, Dark, true, true)), Below(Copy(link.S("body"), 14, Dark), 16),
                  Below(Note(link.S("action")), 18),
                  link.Obj("study").Count > 0 ? Below(StudySummary(link)) : null, Heading("回到原始证据"));
            foreach (var r in link.Rows("anchors"))
                body.Children.Add(Reference(r));
            Inspect("关联研判", body, 703, 758);
            await Done();
        }
        private FrameworkElement Indicators(J d)
        {
            var body = V(
                Heading("从观测中发现指标", null,
                        "先看单位、同源关系和样本差异，再决定能否加入家庭规则。可比较项目可能用于探索试算。"));
            foreach (var r in d.Rows("ideas"))
            {
                var item = r;
                var m = item.Obj("metric");
                var title = Col("* a", Text(m.S("label"), 16, Dark, true),
                                Badge(item.S("stage"), item.B("trial")     ? "jade"
                                                       : item.B("adopted") ? "blue"
                                                                           : "grey"));
                var description =
                    V(Below(title, 9), Below(Copy(item.S("rationale"), 13, Dark), 9),
                      Text(item.S("method") + "    /    " + item.S("direction") + "    /    " + item.S("range"),
                           12, Muted));
                var button = Hit(Col("* 40", description, AlignRight(Icon("right", 17, Accent))),
                                 () => Indicator(item), 18, 15);
                body.Children.Add(Below(Box(button, White, 0, 10), 12));
            }
            if (!d.Rows("ideas").Any())
                body.Children.Add(
                    Note("还没有指标提议。加入两份独立来源的可比观测，或让模型从多份文字中提出问题。"));
            var pager = Pager(d, JumpMind);
            if (pager != null)
                body.Children.Add(pager);
            return body;
        }
        private async Task Indicator(J item)
        {
            var metric = item.Obj("metric");
            var body =
                V(Below(Col("* a", Text(metric.S("label"), 19, Dark, true), Badge(item.S("stage"), "jade"))),
                  Below(Copy(item.S("rationale"), 14, Dark)),
                  Below(Copy(item.S("method") + "   ·   " + item.S("range") + "   ·   " + item.S("direction"))),
                  Below(Note(item.S("rule") + "。" + item.S("question"))));
            if (item.S("hold") != "" && !item.B("adopted"))
                body.Children.Add(Below(Note(item.S("hold"), "gold")));
            if (item.S("reserved") != "")
                body.Children.Add(Below(Copy(item.S("reserved"))));
            body.Children.Add(MarginOf(Heading("样本与反例"), 0, 13));
            foreach (var r in item.Rows("examples"))
                body.Children.Add(Reference(r));
            Window win = null;
            var actions =
                H(item.B("adopted") ? null
                                    : RightGap(Btn("暂时忽略",
                                                   async () =>
                                                   {
                                                       await Changed("ignore", new { id = metric.S("key") });
                                                       win.Close();
                                                   },
                                                   "quiet")),
                  Btn(item.B("adopted") ? "编辑规则" : "设置权重与边界",
                      async () =>
                      {
                          var rev = session.Revision;
                          await Metric(metric, metric.B("commute"));
                          if (rev != session.Revision)
                              win.Close();
                      },
                      "main"));
            win = Dialog("评价指标的依据", body, 720, 773, AlignRight(actions));
            Present(win);
            await Done();
        }
        private FrameworkElement Objects(J d)
        {
            var panel =
                V(Heading("对象与归属", Btn("添加对象", () => Entity(), "", "add"),
                          "优先核实同名小区、期数和门牌。确认归属后才能采用明确允许下级沿用的上级读数。"));
            var search = Input(objectQuery);
            Func<Task> find = () =>
            {
                objectQuery = search.Text.Trim();
                return JumpMind(0);
            };
            search.KeyDown += async (o, e) =>
            {
                try
                {
                    if (e.Key == System.Windows.Input.Key.Enter)
                        await find();
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
            };
            panel.Children.Add(
                Below(Col("* a a", RightGap(search), RightGap(Btn("查找对象", find, "", "search")),
                          Text("共 " + d.S("total") + " 个", 12, Muted)),
                      16));
            foreach (var row in d.Rows("objects"))
            {
                var item = row;
                var identity = V(Below(Text(item.S("name"), 14, Dark, true), 5),
                                 Text(item.S("kind") + "   ·   " + item.S("parent"), 12, Muted));
                panel.Children.Add(Rule());
                panel.Children.Add(MarginOf(
                    Col("2* 1* 108 a a a", identity, Text(item.S("documents") + " 份资料", 12, Muted),
                        Badge(item.S("state")),
                        RightGap(Btn("追溯影响", () => TraceObject(item.S("id")), "link")),
                        RightGap(Btn("关系图", () => Explore("三维关系", item.S("id")), "link", "cube")),
                        Btn("修改", () => Entity(item.S("id")), "quiet", "write")),
                    0, 12, 0, 12));
            }
            var pager = Pager(d, JumpMind);
            if (pager != null)
                panel.Children.Add(pager);
            return Box(panel);
        }

        private async Task Research()
        {
            var d = await session.Read("models");
            var r = d.Obj("research");
            bool active = r.S("status") == "研判中" || r.S("status") == "选取证据";
            var mode = d.S("mode");
            var limit = Pick(new[] { "1", "5", "20", "100", "250", "500", "1000" }, "1");
            var summary = Copy("");
            var route = Copy("");
            var usage = Copy("", 14, Dark);
            var current = Text("正在核对原文", 16, Dark, true);
            var approval = Check("我同意将本轮资料提交给所选模型，并承担可能产生的费用");
            var early = Check("只交叉复核已通读的部分，保留未读队列");
            var intro =
                V(Below(Col("* a", Text(d.S("provider"), 16, Dark, true), Badge("当前空间", "jade")), 9),
                  Below(Copy("先分批通读，再用不同批次的原文交叉复核。每次请求最多 42 段、9,800 字正文。" +
                             "两阶段分别授权，停止后可以从已完成的进度继续。"),
                        19));
            if (active || !d.B("ready"))
            {
                intro.Children.Add(Below(Note(active ? r.S("message") : d.S("detail")), 16));
                if (r.Obj("coverage").Count > 0)
                    intro.Children.Add(Below(Copy(CoverageCopy(r.Obj("coverage")))));
                Window win = null;
                var action = Btn(active ? "停止本轮" : "模型与设置",
                                 async () =>
                                 {
                                     win.Close();
                                     if (active)
                                         await Changed("research", new { action = "stop" });
                                     else
                                         await Navigate("settings");
                                 },
                                 "main");
                win = Dialog("分批研判", intro, 595, 415, AlignRight(action));
                Present(win);
                return;
            }
            J scope = null;
            var inspect = Btn("核对将发送的资料",
                              async () =>
                              {
                                  if (scope != null && scope.N("calls") > 0)
                                      await InspectOutgoing(scope, mode, early.IsChecked == true);
                              },
                              "link", "doc");
            var body = V(intro, Below(Rule(), 17), Below(current, 10), Below(summary, 9), Below(route, 14),
                         Below(early, 9), Field("本次最多调用模型的次数", limit),
                         Below(Box(usage, Pale, 15, 10, Clear), 7), Below(H(inspect), 8),
                         Below(Copy("发送内容包括城市、家庭目标、摘录、日期与有关观测。仅本地、失效和已否定资" +
                                        "料不外发。脱敏仍可能留下地址和家庭细节，请先检查原文。",
                                    12.5),
                               13),
                         approval);
            Func<Task> preview = async () =>
            {
                scope = null;
                inspect.IsEnabled = false;
                limit.IsEnabled = false;
                early.IsEnabled = false;
                approval.IsChecked = false;
                approval.IsEnabled = false;
                usage.Text = "正在检查可送读资料和已完成进度…";
                try
                {
                    scope = await session.Read("research", new { action = "preview", mode = mode,
                                                                 reviewRead = early.IsChecked == true,
                                                                 limit = Int32.Parse(limit.Text) });
                    var c = scope.Obj("coverage");
                    early.Visibility =
                        c.N("first") >= 2 && c.N("unread") > 0 ? Visibility.Visible : Visibility.Collapsed;
                    current.Text =
                        c.S("phase") + (c.N("pending") > 0 ? "   ·   剩余 " + c.S("pending") + " 批" : "");
                    summary.Text = CoverageCopy(c);
                    route.Text =
                        c.S("phase") == "交叉复核"
                            ? "根据共同概念、互补条件、原文近邻和交错抽查重新配对，不把检索提示当作事实。"
                            : "未连上的段落同样纳入通读。长文分段并去重，比较时可能再次引用先前段落。";
                    usage.Text = scope.S("message");
                    approval.IsEnabled = scope.N("calls") > 0;
                    inspect.IsEnabled = approval.IsEnabled;
                }
                catch (Exception ex)
                {
                    usage.Text = Friendly(ex);
                }
                finally
                {
                    limit.IsEnabled = true;
                    early.IsEnabled = true;
                }
            };
            await preview();
            if (Program.Verifying && inspect.IsEnabled)
                await InspectOutgoing(scope, mode, false);
            early.Click += async delegate
            {
                await preview();
            };
            limit.SelectionChanged += async delegate
            {
                await System.Windows.Threading.Dispatcher.Yield();
                await preview();
            };
            bool ok = await Form("分批研判", body, "开始本轮",
                                 async () =>
                                 {
                                     if (scope == null || scope.N("calls") < 1 || approval.IsChecked != true)
                                         throw new NoticeException("请先核对本次范围并确认授权。");
                                     await session.Apply("research", new { action = "continue", mode = mode,
                                                                           reviewRead = early.IsChecked == true,
                                                                           limit = Int32.Parse(limit.Text),
                                                                           ticket = scope.S("ticket") });
                                 },
                                 645, 741);
            if (ok)
                await Explore("全库发现");
        }
    }
}
