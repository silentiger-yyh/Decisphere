using System;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;
using System.Collections.Generic;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private static readonly Dictionary<string, string> glyphs = new Dictionary<string, string> {
            { "board", "M3 3 H10 V13 H3 Z M14 3 H21 V9 H14 Z M14 13 H21 V21 H14 Z M3 17 H10 V21 H3 Z" },
            { "mind", "M5 8 a3 3 0 1 1 0.01 0 M19 8 a3 3 0 1 1 0.01 0 M12 22 a3 3 0 1 1 0.01 0 M8 5 H16 M6.5 " +
                          "8 L10.5 16 M17.5 8 L13.5 16" },
            { "compare", "M3 6 H17 L13 2 M21 18 H7 L11 22 M5 11 V14 M12 10 V14 M19 10 V13" },
            { "library",
              "M3 5 Q3 3 5 3 H10 L13 6 H20 Q22 6 22 8 V18 Q22 21 19 21 H5 Q2 21 2 18 V6 Q2 5 3 5 M3 10 H21" },
            { "family", "M10 3 H21 M3 3 H5 M14 12 H3 M21 12 H19 M10 21 H21 M3 21 H5 M7.5 5.5 a2.5 2.5 0 1 1 " +
                            ".01 0 M16.5 14.5 a2.5 2.5 0 1 1 .01 0 M7.5 23.5 a2.5 2.5 0 1 1 .01 0" },
            { "history", "M3 5 V11 H8 M3 11 A9 9 0 1 1 5 18 M12 7 V12 L16 15" },
            { "settings", "M10 2 H14 L15 5 18 6 21 5 23 9 20 12 23 15 21 19 18 18 15 19 14 22 10 22 9 19 6 " +
                              "18 3 19 1 15 4 12 1 9 3 5 6 6 9 5 Z M12 15.5 a3.5 3.5 0 1 1 .01 0" },
            { "add", "M4 12 H20 M12 4 V20" },
            { "close", "M5 5 L19 19 M19 5 L5 19" },
            { "min", "M5 12 H19" },
            { "max", "M5 5 H19 V19 H5 Z" },
            { "right", "M8 5 L15 12 8 19" },
            { "left", "M15 5 L8 12 15 19" },
            { "down", "M6 9 L12 15 18 9" },
            { "up", "M6 15 L12 9 18 15" },
            { "go", "M3 12 H20 M14 5 L21 12 14 19" },
            { "search", "M10 17.5 a7.5 7.5 0 1 1 .01 0 M15.5 15.5 L22 22" },
            { "loc",
              "M12 22 C8 17 4 14 4 10 A8 8 0 1 1 20 10 C20 14 16 17 12 22 Z M12 13 A3 3 0 1 1 12.01 13" },
            { "spark", "M10 3 Q10 12 1 12 Q10 12 10 22 Q10 12 19 12 Q10 12 10 3 Z M19 1 V7 M16 4 H22" },
            { "check", "M3 12 L9 18 21 5" },
            { "alert", "M12 2 L23 21 H1 Z M12 9 V13 M12 17 V17.3" },
            { "doc", "M5 2 H14 L20 8 V22 H5 Z M14 2 V8 H20 M9 12 H16 M9 16 H15" },
            { "clock", "M12 22 A10 10 0 1 1 12.01 22 M12 6 V12 L16 14" },
            { "upload", "M12 16 V3 M6 9 L12 3 18 9 M3 15 V21 H21 V15" },
            { "refresh",
              "M20 5 V11 H14 M4 19 V13 H10 M4 8 A9 9 0 0 1 19 6 L20 10 M20 16 A9 9 0 0 1 5 18 L4 14" },
            { "globe", "M12 22 A10 10 0 1 1 12.01 22 M2 12 H22 M12 2 Q3 12 12 22 Q21 12 12 2" },
            { "server", "M3 3 H21 V10 H3 Z M3 14 H21 V21 H3 Z M7 6 V7 M7 17 V18" },
            { "arrow", "M5 18 L19 4 M7 4 H19 V16" },
            { "cube", "M12 2 L22 7 V17 L12 22 2 17 V7 Z M2 7 L12 12 22 7 M12 12 V22" },
            { "target", "M12 22 A10 10 0 1 1 12.01 22 M12 17 A5 5 0 1 1 12.01 17 M12 12 L21 3" },
            { "write", "M14 5 L19 10 M4 16 L17 3 22 8 9 21 3 22 Z" },
            { "bars", "M4 20 V13 H7 V20 Z M11 20 V4 H14 V20 Z M18 20 V8 H21 V20 Z" }
        };

        private new static Viewbox Icon(string name, double size, string color)
        {
            var canvas = new Canvas { Width = 24, Height = 24 };
            canvas.Children.Add(new Path { Data = Geometry.Parse(glyphs[name]), Stroke = Ink(color),
                                           StrokeThickness = 1.7, StrokeStartLineCap = PenLineCap.Round,
                                           StrokeEndLineCap = PenLineCap.Round,
                                           StrokeLineJoin = PenLineJoin.Round });
            return new Viewbox { Width = size, Height = size, Child = canvas,
                                 VerticalAlignment = VerticalAlignment.Center };
        }
    }
}
