using System;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private static FrameworkElement EvidenceQuote(J source)
        {
            var text = Copy("", 13, Dark);
            foreach (var row in source.Rows("runs"))
            {
                var span = new Run(row.S("body"));
                if (row.B("mark"))
                {
                    span.FontWeight = FontWeights.SemiBold;
                    span.Foreground = Ink(Main);
                }
                text.Inlines.Add(span);
            }
            if (!source.Rows("runs").Any())
                text.Text = source.S("quote");
            return text;
        }

        private static FrameworkElement Schedule(J model)
        {
            var weekly = model.B("weekly");
            var lines = model.Rows("rows").ToArray();
            var track = new Canvas { Height = 28 + 26 * lines.Length, Margin = new Thickness(0, 0, 0, 0) };
            var meta = V();
            var labels = V();
            int position = 0;
            foreach (var row in lines)
            {
                var label = Text(row.S("n") + "   " + row.S("caption"), 12, position == 0 ? Main : Gold, true);
                label.ToolTip = row.S("caption");
                label.Height = 26;
                labels.Children.Add(label);
                ++position;
            }
            var lead = Text(weekly ? "所在星期" : "对应时刻", 11.5, Muted);
            lead.Height = 24;
            meta.Children.Add(lead);
            meta.Children.Add(labels);
            track.SizeChanged += delegate
            {
                track.Children.Clear();
                double len = Math.Max(0, track.ActualWidth - 44);
                foreach (var tick in model.Rows("ticks"))
                {
                    double x = 22 + tick.D("x") * len;
                    var t = Text(tick.S("label"), 11.5, Muted);
                    t.Width = 44;
                    t.TextAlignment = TextAlignment.Center;
                    Place(track, t, x - 22, 4);
                    var grid = Box(null, Line, 0, 0, Clear);
                    grid.Width = 1;
                    grid.Height = 26 * lines.Length;
                    Place(track, grid, x, 24);
                }
                for (int i = 0; i < lines.Length; i++)
                {
                    var row = lines[i];
                    string color = i == 0 ? ChartBlue : "#E89545";
                    double y = 37 + i * 26;
                    var rail = Box(null, "#E8EDF6", 0, 3, Clear);
                    rail.Width = len;
                    rail.Height = 4;
                    Place(track, rail, 22, y - 2);
                    foreach (var span in row.Rows("spans"))
                    {
                        var band = Box(null, color, 0, 5, Clear);
                        band.Width = Math.Max(3, span.D("width") * len);
                        band.Height = 10;
                        Place(track, band, 22 + span.D("x") * len, y - 5);
                    }
                    foreach (var dot in row.Rows("dots"))
                    {
                        double x = 22 + dot.D("x") * len;
                        if (!weekly)
                        {
                            var cross = Box(null, i == 0 ? "#9FACF5" : "#FFC486", 0, 1, Clear);
                            cross.Width = 1.5;
                            cross.Height = 26 * lines.Length - 12;
                            Place(track, cross, x, 29);
                        }
                        Place(track, Spot(White, 16), x - 8, y - 8);
                        Place(track, Spot(color, 11), x - 5.5, y - 5.5);
                    }
                }
            };
            var panel = Box(Col("145 *", RightGap(meta, 6), track), White, 0, 11, Line);
            panel.Padding = Pad(13, 6);
            panel.ToolTip = weekly ? "只标注原文涉及的星期，不表示全天可用。"
                                   : "圆点代表时刻，色带代表一段时间。序号对应下方原文。";
            return panel;
        }
    }
}
