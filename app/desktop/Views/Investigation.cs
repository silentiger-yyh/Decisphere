using System;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private FrameworkElement StudySummary(J entry)
        {
            var study = entry.Obj("study");
            var metric = study.Obj("candidate").Obj("metric");
            var title = metric.S("label") == "" ? "先核对前提" : "可测指标  ·  " + metric.S("label");
            return Box(V(Below(Col("* a", RightGap(Text(title, 13, Main, true, true)),
                                   Btn("查看决策影响", () => Study(entry), "link", "right")),
                               5),
                         Copy(study.S("question"), 13, Dark)),
                       Paper, 13, 10, Clear);
        }

        private async Task Study(J entry)
        {
            var study = entry.Obj("study");
            var candidate = study.Obj("candidate");
            var m = candidate.Obj("metric");
            var body =
                V(Below(Text(study.S("question"), 18, Dark, true, true), 10),
                  Below(Copy(study.S("because"), 13), 12), Below(Note(study.S("scope"))), Heading("怎样核实"),
                  Below(Copy(study.S("method"), 14, Dark), 8), Below(Copy(study.S("counter"), 13), 14));
            if (study.S("hold") != "")
                body.Children.Add(Below(Note(study.S("hold"), "gold")));
            if (m.Count != 0)
                body.Children.Add(
                    Below(Heading(m.S("label") + "  ·  " + m.S("unit"), null, candidate.S("direction")), 8));
            body.Children.Add(Below(Note(study.S("impact")), 12));
            foreach (var row in study.Rows("targets"))
            {
                var target = row;
                body.Children.Add(
                    Btn(target.S("name") + "   ·   评分依据", () => Detail(target.S("id")), "link", "right"));
            }
            body.Children.Add(MarginOf(Heading("推理所用的原文"), 0, 10));
            foreach (var a in entry.Rows("anchors"))
                body.Children.Add(Reference(a));
            Window win = null;
            int rev = session.Revision;
            var actions =
                m.Count == 0
                    ? null
                    : H(RightGap(Btn(candidate.B("adopted") ? "编辑规则" : "设置权重与边界",
                                     async () =>
                                     {
                                         await Metric(m, m.B("commute"));
                                         if (session.Revision != rev)
                                             win.Close();
                                     },
                                     candidate.B("adopted") ? "quiet" : "main")),
                        candidate.B("adopted")
                            ? Btn("记录实测",
                                  async () =>
                                  {
                                      await Measure(
                                          m.S("key"),
                                          study.Rows("targets").Select(t => t.S("id")).FirstOrDefault() ?? "");
                                      if (session.Revision != rev)
                                          win.Close();
                                  },
                                  "main", "add")
                            : null);
            win = Dialog("从关联到决策", body, 706, 785, actions);
            Present(win);
            await Done();
        }

        private async Task Measure(string key, string id)
        {
            var preferences = await session.Read("preferences");
            var m = preferences.Rows("criteria").FirstOrDefault(t => t.S("key") == key);
            if (m == null)
            {
                Toast("请先在家庭规则中确认指标。");
                return;
            }
            var target = Choices(preferences.Rows("rows"), id, "选择实测对象");
            var value = Input();
            var date = Input(pulse.S("date"));
            var note = Input("", 92);
            var verified = Check("我已核对对象、条件和实际读数", false);
            var content =
                V(Below(Text(m.S("label"), 17, Dark, true, true)),
                  Below(Note(m.S("desc") == "" ? "使用相同的测量条件和单位。" : m.S("desc"))),
                  Field("实测对象", target),
                  Col("* *", RightGap(Field("读数（" + m.S("unit") + "）", value)), Field("实测日期", date)),
                  Field("测量条件和依据", note, "请记录时间、地点和方法。系统将生成一条单独的仅本地资料。"),
                  verified);
            await SaveForm("记录实测", content, "保存实测", "measure",
                           () =>
                               new { key = key, target = Selected(target), value = value.Text, date = date.Text,
                                     note = note.Text, verified = verified.IsChecked == true },
                           590, 645);
        }
    }
}
