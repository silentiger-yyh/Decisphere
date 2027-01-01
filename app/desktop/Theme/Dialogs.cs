using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Input;
using System.Windows.Media.Effects;
using System.Threading.Tasks;
using J = System.Collections.Generic.Dictionary<string, object>;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private Window Front
        {
            get {
                return Application.Current.Windows.Cast<Window>().LastOrDefault(x => x.IsActive) ?? this;
            }
        }
        private bool Confirm(string message)
        {
            return MessageBox.Show(Front, message, "择境", MessageBoxButton.OKCancel, MessageBoxImage.Question,
                                   MessageBoxResult.Cancel) == MessageBoxResult.OK;
        }
        private Window Dialog(string name, FrameworkElement body, double width = 675, double height = 690,
                              FrameworkElement actions = null)
        {
            var owner = Front;
            var win = new Window { Title = name,
                                   Icon = base.Icon,
                                   Owner = owner,
                                   ShowInTaskbar = false,
                                   Background = Ink(White),
                                   FontFamily = FontFamily,
                                   FontSize = 13,
                                   WindowStyle = WindowStyle.SingleBorderWindow,
                                   ResizeMode = ResizeMode.CanResizeWithGrip,
                                   WindowStartupLocation = WindowStartupLocation.CenterOwner,
                                   Width = Math.Min(width, SystemParameters.WorkArea.Width - 42),
                                   Height = Math.Min(height, SystemParameters.WorkArea.Height - 38),
                                   MinWidth = Math.Min(460, width),
                                   MinHeight = 280,
                                   UseLayoutRounding = true,
                                   SnapsToDevicePixels = true };
            TextOptions.SetTextFormattingMode(win, TextFormattingMode.Display);
            var top = V(MarginOf(Text(name, 20, Dark, true), 25, 16, 25, 16), Rule());
            var view = Scroller(MarginOf(body, 25, 18, 20, 18));
            var bottom = actions == null ? null : V(Rule(), MarginOf(actions, 22, 13, 22, 13));
            win.Content = Box(Row("a * a", top, view, bottom), White, 0, 0, Clear);
            win.PreviewKeyDown += (o, e) =>
            {
                if (e.Key == Key.Escape && win.IsEnabled)
                {
                    win.Close();
                    e.Handled = true;
                }
            };
            if (Program.Verifying)
            {
                win.WindowStartupLocation = WindowStartupLocation.Manual;
                win.Left = -18000;
                win.Top = -18000;
                win.Loaded += async (o, e) =>
                {
                    try
                    {
                        await CheckDialog(win);
                    }
                    catch (Exception ex)
                    {
                        Report(ex);
                    }
                };
            }
            return win;
        }
        private void Present(Window win)
        {
            modalDepth++;
            try
            {
                win.ShowDialog();
            }
            finally
            {
                modalDepth--;
            }
        }
        private void Inspect(string title, FrameworkElement body, double width = 730, double height = 740,
                             FrameworkElement actions = null)
        {
            Present(Dialog(title, body, width, height, actions));
        }
        private async Task<bool> Form(string title, FrameworkElement content, string submit, Func<Task> action,
                                      double width = 625, double height = 670, string hint = "")
        {
            Window win = null;
            bool saved = false, working = false;
            var state = Copy(hint, 12);
            var cancel = Btn("取消",
                             () =>
                             {
                                 win.Close();
                                 return Done();
                             },
                             "quiet");
            var ok = Btn(submit,
                         async () =>
                         {
                             if (working)
                                 return;
                             working = true;
                             cancel.IsEnabled = false;
                             content.IsEnabled = false;
                             state.Foreground = Ink(Muted);
                             state.Text = "正在由服务端处理…";
                             try
                             {
                                 await action();
                                 saved = true;
                             }
                             catch (Exception e)
                             {
                                 state.Text = Friendly(e);
                                 state.Foreground = Ink(Rust);
                                 if (Program.Verifying)
                                     Report(e);
                             }
                             finally
                             {
                                 working = false;
                                 content.IsEnabled = true;
                                 cancel.IsEnabled = true;
                             }
                             if (saved)
                                 win.Close();
                         },
                         "main");
            ok.IsDefault = true;
            var bottom = Col("* a a", RightGap(state), RightGap(cancel, 10), ok);
            win = Dialog(title, content, width, height, bottom);
            win.Closing += (o, e) =>
            {
                if (working)
                    e.Cancel = true;
            };
            Present(win);
            await Done();
            return saved;
        }
        private async Task<bool> SaveForm(string title, FrameworkElement content, string submit, string op,
                                          Func<object> request, double width = 625, double height = 670,
                                          string hint = "")
        {
            string notice = "";
            bool success = await Form(title, content, submit,
                                      async () =>
                                      {
                                          var data = await session.Apply(op, request());
                                          notice = data.S("notice");
                                      },
                                      width, height, hint);
            if (success)
                await Reload(notice);
            return success;
        }
        private Button Reference(J item, int version = 0)
        {
            var head = Col("* a", Text(item.S("subject"), 13, Dark, true), Text(item.S("date"), 12, Muted));
            var block = V(
                Below(head, 6), Copy(item.S("quote"), 13, Dark),
                MarginOf(H(RightGap(Badge(item.S("role"), "blue")), Text("打开原文与核实记录   →", 12, Accent)),
                         0, 9));
            return Below(Hit(block, () => Source(item.S("doc"), version, item.S("quote"), item.ContainsKey("start") ? item.N("start") : -1), 15, 13, Paper), 9);
        }
    }
}
