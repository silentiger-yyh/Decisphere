using System;
using System.Windows;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Windows.Controls;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private const string ChartBlue = "#4862ED", ChartOrange = "#EE9656";
        private static void Place(Canvas layer, FrameworkElement mark, double x, double y)
        {
            Canvas.SetLeft(mark, x);
            Canvas.SetTop(mark, y);
            layer.Children.Add(mark);
        }
        private static Shape Plot(string data, string stroke, double width, string fill = Clear)
        {
            return new Path { Data = Geometry.Parse(data), Stroke = Ink(stroke), Fill = Ink(fill),
                              StrokeThickness = width, StrokeLineJoin = PenLineJoin.Round };
        }
        private static Border Spot(string tint, double size = 8)
        {
            var mark = Box(null, tint, 0, size / 2, Clear);
            mark.Height = mark.Width = size;
            return Center(mark);
        }
        private static FrameworkElement ProfileChart(J chart)
        {
            if (!chart.B("radar"))
                return ProfileBars(chart);
            var layer = new Canvas { Width = 332, Height = 240 };
            foreach (var ring in chart.Rows("rings"))
                layer.Children.Add(Plot(ring.S("path"), "#D6DFF4", 1.2));
            foreach (var item in chart.Rows("axes"))
            {
                layer.Children.Add(new Line { X1 = 166, Y1 = 120, X2 = item.D("x"), Y2 = item.D("y"),
                                              Stroke = Ink("#D9E2F5"), StrokeThickness = 1.25 });
                var text = Text(item.S("label"), 13.5, "#465474", true);
                text.TextAlignment = TextAlignment.Center;
                text.Width = 83;
                text.ToolTip = item.S("tip");
                Place(layer, text, item.D("l"), item.D("t"));
            }
            var alt = chart.S("second") != "";
            if (alt)
            {
                var shape = Plot(chart.S("second"), ChartOrange, 2.15, "#19FFAF5B");
                shape.StrokeDashArray = new DoubleCollection { 3, 1.65 };
                layer.Children.Add(shape);
            }
            layer.Children.Add(Plot(chart.S("line"), ChartBlue, 2.55, "#334962F0"));
            foreach (var item in chart.Rows("axes"))
            {
                if (alt)
                {
                    var other = item.Obj("alt");
                    Place(layer, Spot(ChartOrange, 5), other.D("x") - 2.5, other.D("y") - 2.5);
                }
                var marker = Spot(ChartBlue, 8);
                marker.BorderBrush = Ink(White);
                marker.BorderThickness = new Thickness(1.5);
                marker.ToolTip = item.S("tip");
                Place(layer, marker, item.Obj("main").D("x") - 4, item.Obj("main").D("y") - 4);
            }
            var view = new Viewbox { Child = layer, Stretch = Stretch.Uniform, MaxHeight = 232,
                                     ToolTip = chart.S("note") };
            var legend = Col(
                "* *",
                AlignRight(RightGap(
                    Col("15 *", RightGap(Spot(ChartBlue), 7), Text(chart.S("name"), 12, Dark, true)), 12)),
                alt ? Col("15 *", RightGap(Spot(ChartOrange), 7), Text(chart.S("other"), 12, Muted)) : null);
            var chartBox = V(view, MarginOf(legend, 0, 3));
            chartBox.VerticalAlignment = VerticalAlignment.Center;
            return chartBox;
        }
        private static FrameworkElement ProfileBars(J chart)
        {
            var caption = chart.S("caption");
            var mini = V(Below(Text(caption == "" ? "主要分项  ·  偏好符合度" : caption, 12, Muted), 17));
            foreach (var r in chart.Rows("mini"))
            {
                mini.Children.Add(Below(Col("* a", Text(r.S("name"), 13, Dark, true),
                                            Text(r.S("value") + "  ·  " + r.S("flag"), 12, Main, true)),
                                        8));
                mini.Children.Add(Below(ScaleBar(r.D("score"), r.D("score"), ChartBlue), 17));
            }
            mini.VerticalAlignment = VerticalAlignment.Center;
            return MarginOf(mini, 18, 12, 18);
        }
        private static FrameworkElement ScaleBar(double low, double high, string color)
        {
            var bar = new Grid { Height = 5, VerticalAlignment = VerticalAlignment.Center };
            bar.Children.Add(Box(null, "#EDF0F7", 0, 3, Clear));
            foreach (var row in new[] { new { Value = high, Color = "#C7D0FC" },
                                        new { Value = low, Color = color } })
            {
                var fill = Box(null, row.Color, 0, 3, Clear);
                fill.HorizontalAlignment = HorizontalAlignment.Left;
                var amount = row.Value;
                bar.SizeChanged += delegate
                {
                    fill.Width = bar.ActualWidth * amount / 100;
                };
                bar.Children.Add(fill);
            }
            return bar;
        }
    }
}
