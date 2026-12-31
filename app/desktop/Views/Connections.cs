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
        private async Task ConnectionDialog()
        {
            var old = session == null ? new Endpoint() : session.Endpoint;
            var which =
                Pick(new[] { "本机独立服务", "远程服务器" }, old.Remote ? "远程服务器" : "本机独立服务");
            var entry = Input(old.Url);
            var secret = new PasswordBox { Password = old.Token, FontSize = 14, Padding = Pad(10, 8),
                                           BorderBrush = Ink(Line), MaxLength = 255 };
            var remote =
                V(Field("服务地址", entry, "例如 https://my-server.example:18420   ·   只填地址和端口"),
                  Field("访问令牌", secret, "凭据由 Windows 当前用户加密保护。"));
            var local =
                Note("桌面程序单独启动本机分析服务。模型、资料和计算都在本机服务内，退出桌面程序时一并停止。");
            Action update = () =>
            {
                remote.Visibility = which.SelectedIndex == 0 ? Visibility.Collapsed : Visibility.Visible;
                local.Visibility = which.SelectedIndex == 0 ? Visibility.Visible : Visibility.Collapsed;
            };
            update();
            which.SelectionChanged += delegate
            {
                update();
            };
            var body = V(
                Field("后端位置", which), local, remote,
                MarginOf(
                    Copy("远程模式使用服务器上的资料与模型。不会自动迁移当前资料。保存前将先验证服务器连接。"),
                    0, 18));
            await Form("连接分析服务", body, "验证并切换",
                       async () =>
                       {
                           var next = which.SelectedIndex == 0
                                          ? new Endpoint()
                                          : new Endpoint { Url = entry.Text.Trim(), Token = secret.Password };
                           if (which.SelectedIndex != 0 && !next.Remote)
                               throw new NoticeException("请填写远程服务地址。");
                           await SwitchTo(next, true);
                       },
                       565, 545);
        }
        private async Task CreateExample(string op)
        {
            var r = await session.Apply(op);
            ClearNavigation();
            await Reload(r.S("notice"), "board");
        }
        private async Task SpaceDialog()
        {
            var rows = V(Heading("已有空间", null, "各空间单独管理证据、家庭规则和模型授权。"));
            Window win = null;
            foreach (var s in context.Rows("spaces"))
            {
                var entry = s;
                var current = entry.S("id") == session.Space;
                var name = V(Below(Text(entry.S("name"), 14, Dark, true), 5),
                             Text(entry.S("city") + "  ·  版本 " + entry.S("rev") +
                                      (entry.B("demo") ? "  ·  虚构案例" : ""),
                                  12, Muted));
                rows.Children.Add(Below(
                    Hit(Col("* a", name, current ? (UIElement)Badge("当前", "jade") : Icon("right", 16, Muted)),
                        async () =>
                        {
                            win.Close();
                            if (current)
                                return;
                            session.Space = entry.S("id");
                            ClearNavigation();
                            await Navigate("board");
                        },
                        15, 12, current ? Pale : Paper),
                    9));
            }
            rows.Children.Add(MarginOf(Rule(), 0, 9, 0, 21));
            rows.Children.Add(Heading("新建城市空间"));
            var city = Pick(context.Strings("cities"), "武汉市", true);
            var title = Input("我的购房决策");
            var budget = Input();
            var beds = Input();
            var state = Copy("预算按一次性购置总支出填写，包含房款、税费和必要服务费。可以留空。", 12);
            var add = Btn("创建空间",
                          async () =>
                          {
                              var data =
                                  await session.Apply("create", new { city = city.Text, title = title.Text,
                                                                      budget = budget.Text, beds = beds.Text });
                              win.Close();
                              ClearNavigation();
                              await Reload(data.S("notice"), "board");
                          },
                          "main", "add");
            rows.Children.Add(
                Col("1* 1.6*", RightGap(Field("意向城市 · 可输入", city)), Field("空间名称", title)));
            rows.Children.Add(Col("* *", RightGap(Field("总预算上限（万）", budget)), Field("至少几室", beds)));
            rows.Children.Add(Below(state, 16));
            rows.Children.Add(AlignRight(add));
            rows.Children.Add(MarginOf(Rule(), 0, 20, 0, 15));
            rows.Children.Add(Copy("在独立空间体验虚构资料"));
            rows.Children.Add(MarginOf(H(RightGap(Btn("武汉家庭案例",
                                                      async () =>
                                                      {
                                                          win.Close();
                                                          await CreateExample("sample");
                                                      })),
                                         Btn("1,200 条来稿",
                                             async () =>
                                             {
                                                 win.Close();
                                                 await CreateExample("corpus");
                                             }),
                                         MarginOf(Btn("万条关联案例",
                                                      async () =>
                                                      {
                                                          win.Close();
                                                          await ExampleDiscovery();
                                                      }),
                                                  10)),
                                       0, 12));
            win = Dialog("切换决策空间", rows, 600, 737);
            Present(win);
            await Done();
        }
    }
}
