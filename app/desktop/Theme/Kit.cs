using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Media;
using System.Windows.Controls;
using System.Windows.Shapes;
using System.Windows.Automation;
using System.Windows.Input;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private const string Dark = "#1C263F", Muted = "#64718B", Light = "#7986A1", Accent = "#4459DD",
                             Main = "#4054DC", Line = "#E4E8F1", Fade = "#F3F5FA", Pale = "#EDF1FF",
                             Rust = "#C14A46", Gold = "#A56112", Paper = "#F5F7FB", White = "#FFFFFF",
                             Clear = "#00000000", Rail = "#FFFFFF", AccentSoft = "#5D70E6";
        private static readonly Dictionary<string, Brush> BrushesByName = new Dictionary<string, Brush>();
        private static Brush Ink(string color)
        {
            Brush b;
            if (!BrushesByName.TryGetValue(color, out b))
            {
                b = (Brush) new BrushConverter().ConvertFromString(color);
                b.Freeze();
                BrushesByName[color] = b;
            }
            return b;
        }
        private static Thickness Pad(double x, double y)
        {
            return new Thickness(x, y, x, y);
        }
        private static T MarginOf<T>(T e, double l = 0, double t = 0, double r = 0, double b = 0)
            where T : FrameworkElement
        {
            e.Margin = new Thickness(l, t, r, b);
            return e;
        }
        private static T Below<T>(T e, double margin = 12)
            where T : FrameworkElement
        {
            return MarginOf(e, 0, 0, 0, margin);
        }
        private static T RightGap<T>(T e, double margin = 10)
            where T : FrameworkElement
        {
            return MarginOf(e, 0, 0, margin);
        }
        private static T Center<T>(T e)
            where T : FrameworkElement
        {
            e.VerticalAlignment = VerticalAlignment.Center;
            return e;
        }
        private static T AlignRight<T>(T e)
            where T : FrameworkElement
        {
            e.HorizontalAlignment = HorizontalAlignment.Right;
            return e;
        }
        private static TextBlock Text(string value, double size = 14, string color = Dark, bool strong = false,
                                      bool wrap = false)
        {
            var t = new TextBlock { Text = value ?? "",
                                    FontSize = size,
                                    Foreground = Ink(color),
                                    FontWeight = strong ? FontWeights.SemiBold : FontWeights.Normal,
                                    TextWrapping = wrap ? TextWrapping.Wrap : TextWrapping.NoWrap,
                                    TextTrimming = wrap ? TextTrimming.None : TextTrimming.CharacterEllipsis,
                                    VerticalAlignment = VerticalAlignment.Center };
            if (wrap)
            {
                t.LineStackingStrategy = LineStackingStrategy.BlockLineHeight;
                t.LineHeight = size * 1.64;
            }
            return t;
        }
        private static TextBlock Copy(string s, double size = 13, string color = Muted)
        {
            return Text(s, size, color, false, true);
        }
        private static TextBlock Num(string value, double size = 18, string color = Dark, bool bold = true)
        {
            var t = Text(value, size, color, bold);
            t.FontFamily = new FontFamily("Segoe UI, Microsoft YaHei UI");
            return t;
        }
        private static StackPanel V(params UIElement[] items)
        {
            var panel = new StackPanel();
            foreach (var item in items)
                if (item != null)
                    panel.Children.Add(item);
            return panel;
        }
        private static StackPanel H(params UIElement[] items)
        {
            var panel = V(items);
            panel.Orientation = Orientation.Horizontal;
            panel.VerticalAlignment = VerticalAlignment.Center;
            return panel;
        }
        private static GridLength Units(string part)
        {
            if (part == "a")
                return GridLength.Auto;
            if (part.EndsWith("*"))
                return new GridLength(
                    part == "*"
                        ? 1
                        : Double.Parse(part.TrimEnd('*'), System.Globalization.CultureInfo.InvariantCulture),
                    GridUnitType.Star);
            return new GridLength(Int32.Parse(part));
        }
        private static Grid GridOf(bool col, string sizes, params UIElement[] items)
        {
            var g = new Grid();
            foreach (var s in sizes.Split(' '))
            {
                if (col)
                    g.ColumnDefinitions.Add(new ColumnDefinition { Width = Units(s) });
                else
                    g.RowDefinitions.Add(new RowDefinition { Height = Units(s) });
            }
            for (int i = 0; i < items.Length; i++)
            {
                var item = items[i];
                if (item == null)
                    continue;
                if (col)
                    Grid.SetColumn(item, i);
                else
                    Grid.SetRow(item, i);
                g.Children.Add(item);
            }
            return g;
        }
        private static Grid Col(string sizes, params UIElement[] items)
        {
            return GridOf(true, sizes, items);
        }
        private static Grid Row(string sizes, params UIElement[] items)
        {
            return GridOf(false, sizes, items);
        }
        private static Border Box(UIElement content, string color = White, double padding = 18,
                                  double radius = 12, string edge = Line)
        {
            return new Border { Background = Ink(color),
                                Padding = new Thickness(padding),
                                CornerRadius = new CornerRadius(radius),
                                BorderBrush = Ink(edge),
                                BorderThickness = new Thickness(edge == Clear ? 0 : 1),
                                Child = content };
        }
        private static Border Rule()
        {
            return new Border { Background = Ink(Line), Height = 1 };
        }
        private static Border Badge(string label, string tone = "grey")
        {
            var fg = tone == "good"   ? "#147A68"
                     : tone == "jade" ? Accent
                     : tone == "gold" ? Gold
                     : tone == "rust" ? Rust
                     : tone == "blue" ? "#247292"
                                      : Muted;
            var bg = tone == "good"   ? "#E4F6F1"
                     : tone == "jade" ? Pale
                     : tone == "gold" ? "#FFF4DE"
                     : tone == "rust" ? "#FDEDEC"
                     : tone == "blue" ? "#E8F6FC"
                                      : Fade;
            var b = Box(Text(label, 11.5, fg, true), bg, 0, 6, Clear);
            b.Padding = Pad(9, 4);
            b.VerticalAlignment = VerticalAlignment.Center;
            b.HorizontalAlignment = HorizontalAlignment.Left;
            return b;
        }
        private static ScrollViewer Scroller(UIElement child)
        {
            return new ScrollViewer { Content = child, VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                                      HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled,
                                      Focusable = false, PanningMode = PanningMode.VerticalOnly };
        }
        private static string Friendly(Exception e)
        {
            var own = e as NoticeException;
            if (own != null)
                return own.Message;
            if (e is TaskCanceledException)
                return "连接超时。请检查服务状态后刷新，以免重复提交。";
            if (e is System.Net.Http.HttpRequestException)
                return "未能连接分析服务。请检查后端、网络或 HTTPS 证书。";
            if (e is System.IO.IOException || e is UnauthorizedAccessException)
                return "文件正被占用或无法访问。请检查目录和访问权限。";
            return "此操作未能完成，请先保留输入，检查服务和文件后重试。";
        }
        private Button ButtonOf(UIElement content, Func<Task> action, string background, string border,
                                double horizontal = 14, double vertical = 8)
        {
            var button = new Button { Content = content,
                                      Background = Ink(background),
                                      BorderBrush = Ink(border),
                                      BorderThickness = new Thickness(border == Clear ? 0 : 1),
                                      Padding = Pad(horizontal, vertical),
                                      VerticalAlignment = VerticalAlignment.Center };
            button.Click += async (o, e) =>
            {
                if (!button.IsEnabled)
                    return;
                button.IsEnabled = false;
                try
                {
                    await action();
                }
                catch (Exception ex)
                {
                    Report(ex);
                }
                finally
                {
                    button.IsEnabled = true;
                }
            };
            return button;
        }
        private Button Btn(string label, Func<Task> action, string style = "", string icon = "")
        {
            bool main = style == "main", text = style == "link" || style == "quiet",
                 seg = style == "on" || style == "off";
            string bg = main ? Main : style == "on" ? Pale : text || style == "off" ? Clear : White;
            string fg = main                                 ? White
                        : style == "warn"                    ? Rust
                        : style == "quiet" || style == "off" ? Muted
                        : style == "link" || style == "on"   ? Main
                                                             : Dark;
            var caption = Text(label, 13, fg, main || style == "on");
            var content = icon == "" ? (UIElement)caption : H(RightGap(Icon(icon, 16, fg), 7), caption);
            var b = ButtonOf(content, action, bg, main || text || seg ? Clear : Line,
                             text  ? 7
                             : seg ? 13
                                   : 16,
                             text  ? 5
                             : seg ? 8
                                   : 9);
            AutomationProperties.SetName(b, label);
            if (!text && !seg)
                b.MinHeight = 37;
            return b;
        }
        private Button Hit(UIElement content, Func<Task> action, double x = 0, double y = 0, string bg = Clear)
        {
            var btn = ButtonOf(content, action, bg, Clear, x, y);
            btn.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            btn.VerticalContentAlignment = VerticalAlignment.Stretch;
            return btn;
        }
        private Button Square(string icon, string hint, Func<Task> action, string color = Muted,
                              double size = 16)
        {
            var b = ButtonOf(Icon(icon, size, color), action, Clear, Clear, 8, 8);
            b.ToolTip = hint;
            AutomationProperties.SetName(b, hint);
            return b;
        }
        private static TextBox Input(string text = "", int height = 0, bool readOnly = false)
        {
            var e = new TextBox { Text = text ?? "", IsReadOnly = readOnly };
            if (height > 0)
            {
                e.TextWrapping = TextWrapping.Wrap;
                e.AcceptsReturn = true;
                e.Height = height;
                e.VerticalContentAlignment = VerticalAlignment.Top;
                e.VerticalScrollBarVisibility = ScrollBarVisibility.Auto;
            }
            return e;
        }
        private static FrameworkElement WithHint(TextBox field, string label)
        {
            AutomationProperties.SetName(field, label);
            var hint = Text(label, 13, Muted);
            hint.IsHitTestVisible = false;
            hint.Margin = new Thickness(13, 0, 9, 0);
            hint.VerticalAlignment = VerticalAlignment.Center;
            var host = new Grid();
            host.Children.Add(field);
            host.Children.Add(hint);
            Action show = () => hint.Visibility =
                field.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
            field.TextChanged += delegate
            {
                show();
            };
            show();
            return host;
        }
        private static CheckBox Check(string label, bool value = false)
        {
            return new CheckBox { Content = Copy(label, 13, Dark), IsChecked = value,
                                  VerticalAlignment = VerticalAlignment.Center, Margin = Pad(0, 4) };
        }
        private static StackPanel Field(string label, FrameworkElement element, string hint = "")
        {
            AutomationProperties.SetName(element, label);
            return Below(V(Below(Text(label, 12, Muted, true), 6), element,
                           hint != "" ? MarginOf(Copy(hint, 12), 0, 5) : null),
                         14);
        }
        private static ComboBox Pick(IEnumerable<string> options, string selected = "", bool editable = false)
        {
            var c = new ComboBox { IsEditable = editable, IsTextSearchEnabled = true };
            foreach (var op in options)
                c.Items.Add(op);
            c.SelectedItem = selected;
            if (editable)
                c.Text = selected;
            else if (c.SelectedIndex < 0 && c.Items.Count > 0)
                c.SelectedIndex = 0;
            return c;
        }
        private static ComboBox Choices(IEnumerable<J> list, string selected = "", string blank = "",
                                        string label = "name", string id = "id")
        {
            var item = new ComboBox { IsTextSearchEnabled = true };
            if (!String.IsNullOrEmpty(blank))
                item.Items.Add(new ComboBoxItem { Content = blank, Tag = "" });
            foreach (var r in list)
            {
                var o = new ComboBoxItem { Content = r.S(label), Tag = r.S(id) };
                item.Items.Add(o);
                if (r.S(id) == selected)
                    item.SelectedItem = o;
            }
            if (item.SelectedIndex < 0 && item.Items.Count > 0)
                item.SelectedIndex = 0;
            return item;
        }
        private static string Selected(ComboBox c)
        {
            var o = c.SelectedItem as ComboBoxItem;
            return o == null ? c.Text : (string)o.Tag;
        }
        private static Task Done()
        {
            return Task.FromResult(true);
        }
        private static Border Note(string text, string tone = "jade")
        {
            return Box(Copy(text, 13,
                            tone == "gold"   ? Gold
                            : tone == "rust" ? Rust
                                             : Main),
                       tone == "gold"   ? "#FFF6E7"
                       : tone == "rust" ? "#FFF0EE"
                                        : Pale,
                       14, 8, Clear);
        }
        private static Grid Heading(string title, UIElement action = null, string sub = "")
        {
            return Below(Col("* a",
                             V(Text(title, 17, Dark, true), sub == "" ? null : MarginOf(Copy(sub, 12), 0, 5)),
                             action),
                         14);
        }
    }
}
