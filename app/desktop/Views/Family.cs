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
        private FrameworkElement Family(J d)
        {
            var controls = H(RightGap(Btn("增加工作地点", () => Metric(null, true), "", "loc")),
                             Btn("添加指标", () => Metric(null, false), "main", "add"));
            var general =
                Box(V(Heading(d.S("title"), Btn("修改需求与决定", () => EditHousehold(d), "link", "write"),
                              d.S("city") + "  ·  比较层级为" + d.S("level")),
                      Copy(d.S("goals") == "" ? "还没有长期目标。可以写下日常作息、未来家庭安排和可接受的妥协。"
                                              : d.S("goals"),
                           14, Dark)));
            var commute = V(Heading("家庭通勤", controls,
                                    "每个地点独立设置时间上限和权重。权重越高，该路线对总分影响越大。"));
            var criteria = V(Heading("评价规则", Btn("发现新指标", () => Explore("指标"), "link", "spark"),
                                     "总成本、挂牌价和成交价分开处理。硬限制先执行，权重只影响候选比较。"));
            var inactive = V();
            foreach (var r in d.Rows("criteria"))
            {
                var m = r;
                bool enabled = m.B("enabled") && (m.S("usage") != "未参与");
                var badge = Badge(m.S("usage"), enabled ? "jade" : "grey");
                var title = V(Below(Text(m.S("label"), 14, Dark, true), 4), Text(m.S("anchors"), 12, Muted));
                var goal = V(Below(Text(m.S("bound"), 13, Dark, true), 4),
                             Text(m.B("commute") ? m.S("share") : m.S("direction"), 12, Muted));
                var line = Hit(Col("2* * 98 28", title, goal, badge, Icon("write", 16, Muted)),
                               () => Metric(m, m.B("commute")), 1, 12);
                var panel = m.B("commute") ? commute : enabled ? criteria : inactive;
                panel.Children.Add(Rule());
                panel.Children.Add(line);
            }
            if (!d.Rows("criteria").Any(m => m.B("commute")))
                commute.Children.Add(
                    Note("可以同时为家人、不同办公点或轮班地点安排通勤。相同地点涉及多位成员时请明确归属。"));
            if (inactive.Children.Count > 0)
            {
                var fold = new Expander { Header = "参考项与停用项", Content = MarginOf(inactive, 0, 12),
                                          Foreground = Ink(Main), FontSize = 13 };
                criteria.Children.Add(MarginOf(fold, 0, 14));
            }
            var body =
                V(Below(general, 16), Below(Box(commute, White, 21), 16), Below(Box(criteria, White, 21)));
            if (d.Rows("ignored").Any())
            {
                var ignored = V(Heading("已忽略的指标提议"));
                foreach (var i in d.Rows("ignored"))
                {
                    var key = i.S("id");
                    ignored.Children.Add(Col("* a", Text(i.S("name")),
                                             Btn("恢复", () => Changed("ignore", new { id = key }), "link")));
                }
                body.Children.Add(Box(ignored));
            }
            return body;
        }
        private async Task EditHousehold(J d)
        {
            var name = Input(d.S("title"));
            var level = Pick(d.Strings("levels"), d.S("level"));
            var goal = Input(d.S("goals"), 120);
            var choice = Choices(d.Rows("rows"), d.S("decided"), "尚未决定");
            var note = Input(d.S("finalNote"), 95);
            var body = V(
                Col("2* *", RightGap(Field("空间名称", name)), Field("比较层级", level)),
                Field("家庭目标与生活安排", goal, "用于发现与你相关的线索。明确的硬限制与权重请在规则中设置。"),
                Field("家庭最终选择", choice), Field("决定的理由、取舍与复盘", note));
            await SaveForm("家庭需求与决定", body, "保存家庭需求", "household",
                           () => new { title = name.Text, level = level.Text, goals = goal.Text,
                                       decided = Selected(choice), finalNote = note.Text },
                           610, 660);
        }
        private async Task Metric(J input, bool commute)
        {
            bool create = input == null;
            var m = input ?? new J();
            var label = Input(m.S("label"));
            var unit = Input(commute ? "分钟" : m.S("unit"));
            if (!create)
                unit.IsReadOnly = true;
            var member = Input(m.S("member"));
            var place = Input(m.S("place"));
            var lat = Input(m.S("lat"));
            var lon = Input(m.S("lon"));
            if (!create && commute)
                place.IsReadOnly = true;
            var weight = Input(m.S("weight"));
            var limit = Input(m.S("limit"));
            var ideal = Input(m.S("ideal"));
            var worst = Input(m.S("worst"));
            var half = Input(m.S("half"));
            var age = Input(m.S("maxAge"));
            var verification = Input(m.S("verificationMinutes"));
            var desc = Input(m.S("desc"), 74);
            var latest = Check("按最新核实的观测更新", create || m.B("latest"));
            var enabled = Check("启用此项", create || m.B("enabled"));
            var personal = Check("允许使用本人核实的体验读数", m.B("personal"));
            var content =
                V(commute ? Col("* 1.6*", RightGap(Field("家庭成员", member)), Field("工作地点", place))
                          : Col("2* *", RightGap(Field("指标名称", label)), Field("单位", unit)),
                  Col("* *", RightGap(Field("相对权重", weight)),
                      Field(commute ? "通勤上限（分钟）" : "硬门槛 · 可留空", limit)),
                  Col("* * *", RightGap(Field("满分读数", ideal)), RightGap(Field("50 分读数 · 可选", half)),
                      Field("零分读数", worst)),
                  Below(Copy("满分值低于零分值时，读数越低越好，硬门槛为上限。只限制、不加权时把权重填为 0。"),
                        14),
                  Col("* *", RightGap(Field("复核间隔（天）· 0 表示不限制", age)), Below(latest)),
                  Field("预计核实耗时（分钟）· 可留空", verification, "价值相当时优先核实耗时较短的项目。"),
                  Field("适用范围和测量口径", desc), Below(enabled, 6), personal);
            if (commute)
            {
                var location =
                    V(Col("* *", RightGap(Field("经度", lon)), Field("纬度", lat)),
                      Copy("只用于地理位置视图。请与候选使用同一坐标系，直线距离不参与通勤评分。", 12));
                content.Children.Add(
                    MarginOf(new Expander { Header = "工作地点坐标 · 可选", Content = MarginOf(location, 0, 10),
                                            Foreground = Ink(Main) },
                             0, 14));
            }
            if (commute && m.S("routeLabel") != "")
                content.Children.Insert(0, Below(Note("关联路线  ·  " + m.S("routeLabel"))));
            ComboBox route = null;
            if (create)
            {
                var defaults = await session.Read("metricDefaults", new { commute = commute });
                var routes = defaults.Rows("routes").ToList();
                if (commute && routes.Count > 0)
                {
                    route = Choices(routes, "", "单独填写工作地点");
                    route.SelectionChanged += delegate
                    {
                        var use = routes.FirstOrDefault(t => t.S("id") == Selected(route));
                        place.Text = use == null ? "" : use.S("place");
                        place.IsReadOnly = use != null;
                    };
                    content.Children.Insert(
                        0, Field("关联已有通勤资料", route,
                                 "选择后沿用该路线的时段和交通方式。不同口径的记录保持分开。"));
                }
                weight.Text = defaults.S("weight");
                age.Text = defaults.S("maxAge");
                ideal.Text = defaults.S("ideal");
                worst.Text = defaults.S("worst");
                desc.Text = defaults.S("desc");
            }
            await SaveForm(commute ? "家庭通勤规则" : "评价指标", content, "保存规则", "metric",
                           () => new { key = route == null ? m.S("key") : Selected(route), label = label.Text,
                                       unit = unit.Text, member = member.Text, place = place.Text,
                                       lat = lat.Text, lon = lon.Text, weight = weight.Text, limit = limit.Text,
                                       ideal = ideal.Text, worst = worst.Text, half = half.Text,
                                       verificationMinutes = verification.Text, desc = desc.Text,
                                       maxAge = age.Text, enabled = enabled.IsChecked == true,
                                       latest = latest.IsChecked == true, personal = personal.IsChecked == true,
                                       commute = commute },
                           640, 758);
        }
        private async Task Entity(string id = "")
        {
            var d = await session.Read("entityView", new { id = id });
            var name = Input(d.S("name"));
            var kind = Pick(d.Strings("kinds"), d.S("kind"));
            var parent = Choices(d.Rows("parents"), d.S("parent"), "无上级对象");
            var aliases = Input(d.S("aliases"));
            var status = Pick(d.Strings("statuses"), d.S("status"));
            var pauseReason = Input(d.S("pauseReason"));
            pauseReason.MaxLength = 240;
            var pauseField = Field("暂放原因 · 可选，系统会同时记录硬条件和核实分数", pauseReason);
            pauseField.Visibility = status.Text == "暂放" ? Visibility.Visible : Visibility.Collapsed;
            status.SelectionChanged += delegate
            {
                pauseField.Visibility =
                    (string)status.SelectedItem == "暂放" ? Visibility.Visible : Visibility.Collapsed;
            };
            var note = Input(d.S("note"), 78);
            var lat = Input(d.S("lat"));
            var lon = Input(d.S("lon"));
            var body =
                V(d.B("generated")
                      ? Below(Note("系统从原文提议了这个对象。请确认名称与上级，特别留意同名异地和不同期数。",
                                   "gold"))
                      : null,
                  Col("2* *", RightGap(Field("名称", name)), Field("类型", kind)),
                  Col("2* *", RightGap(Field("上级对象", parent)), Field("比较状态", status)), pauseField,
                  Field("别名 · 多个用顿号隔开", aliases),
                  Col("* *", RightGap(Field("经度 · 可选", lon)), Field("纬度 · 可选", lat)),
                  Field("备注", note));
            await SaveForm("对象档案", body, "确认对象", "entity",
                           () =>
                               new { id = id, name = name.Text, kind = kind.Text, parent = Selected(parent),
                                     status = status.Text, pauseReason = pauseReason.Text,
                                     aliases = aliases.Text, note = note.Text, lat = lat.Text, lon = lon.Text },
                           613, 707);
        }
    }
}
