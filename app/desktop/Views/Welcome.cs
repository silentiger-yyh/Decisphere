using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private static FrameworkElement Journey()
        {
            var art = new Canvas { Width = 372, Height = 222 };
            Place(art, Spot("#EAF0FF", 211), 86, 5);
            art.Children.Add(Plot("M6,147 C118,143 69,42 174,56 S254,191 366,112", "#A1BAFC", 2));
            var line = Plot("M16,42 C116,35 100,190 201,166 S262,29 356,50", "#A2AFF2", 2);
            line.StrokeDashArray = new DoubleCollection { 4, 5 };
            art.Children.Add(line);
            foreach (var position in new[] { new Point(49, 137), new Point(273, 128), new Point(317, 88),
                                             new Point(104, 94), new Point(135, 160), new Point(235, 59) })
            {
                Place(art, Spot(White, 15), position.X - 7.5, position.Y - 7.5);
                Place(art, Spot("#5777EB", 8), position.X - 4, position.Y - 4);
            }
            var icons = new[] { "doc", "loc", "clock", "mind" };
            var offsets =
                new[] { new Point(44, 23), new Point(282, 26), new Point(67, 143), new Point(261, 149) };
            for (int i = 0; i < 4; i++)
            {
                Place(art, Box(Icon(icons[i], 23, i == 1 ? "#D48549" : Main), White, 13, 13, "#DBE3FB"),
                      offsets[i].X, offsets[i].Y);
            }
            Place(art, Spot("#CCD9FF", 97), 142, 61);
            Place(art, Spot(White, 85), 148, 67);
            Place(art, Art("Brand", 55, 55), 163, 82);
            return new Viewbox { Child = art, Stretch = Stretch.Uniform, MaxHeight = 245 };
        }
        private UIElement StartTile(string icon, string title, string copy, string label,
                                    System.Func<Task> action)
        {
            var top =
                H(RightGap(Box(Icon(icon, 19, Main), Pale, 9, 10, Clear), 12), Text(title, 16, Dark, true));
            var text = V(Below(top, 16), Below(Copy(copy, 13), 17), H(Btn(label, action, "link", "go")));
            return Box(text, White, 23, 15);
        }
        private FrameworkElement Empty(J d)
        {
            var intro = V(Below(Text("从一条线索开始", 29, Dark, true), 12),
                          Below(Copy("把聊天、截图、网页或看房笔记放进来。择境会从积累的资料中发现联系，标出" +
                                         "分歧，再结合家庭需求给出比较依据。",
                                     14, "#48597A"),
                                24),
                          H(Btn("收集第一份资料", Collect, "main", "add")));
            intro.VerticalAlignment = VerticalAlignment.Center;
            var panel = Box(Col("1.12* *", MarginOf(intro, 36, 33, 6, 33), MarginOf(Journey(), 4, 24, 24, 24)),
                            White, 0, 16);
            panel.Background = (Brush)FindResource("Highlight");
            return V(
                Below(panel, 24), Heading("先试一试", null, "虚构案例会在独立的空间打开。"),
                Col("* * *",
                    RightGap((FrameworkElement)StartTile("board", "看看评分依据",
                                                         "从五个候选出发，追溯影响排序的证据和还需核实的条件。",
                                                         "打开武汉案例", () => CreateExample("sample")),
                             16),
                    RightGap((FrameworkElement)StartTile(
                                 "mind", "发现隐藏联系",
                                 "用 1,200 条碎片资料，查看系统如何提炼指标、发现分歧。", "体验全库发现",
                                 async () =>
                                 {
                                     await CreateExample("corpus");
                                     await Explore("全库发现");
                                 }),
                             16),
                    StartTile("family", "设置家庭偏好", "分别添加家人的工作地点、可接受的通勤时间和优先级。",
                              "编辑家庭需求", () => Navigate("family"))));
        }
    }
}
