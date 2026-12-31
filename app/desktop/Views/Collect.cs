using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Input;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using System.Threading.Tasks;
using Microsoft.Win32;
using J = System.Collections.Generic.Dictionary<string, object>;
using FileDialog = Microsoft.Win32.OpenFileDialog;

namespace Decisphere
{
    internal sealed partial class Shell
    {
        private sealed class Attachment
        {
            internal string Name, FilePath;
            internal byte[] ClipboardImage;
            internal object Send(int from, int to)
            {
                var bytes = ClipboardImage ?? File.ReadAllBytes(FilePath);
                return new { name = Name, body = Convert.ToBase64String(bytes), from = from, to = to };
            }
        }
        private async Task Collect()
        {
            var meta = await session.Read("metadata");
            var source = Input();
            var title = Input();
            var tags = Input();
            var origin = Input();
            var text = Input("", 146);
            var url = Input();
            var date = Input(meta.S("date"));
            var until = Input();
            var channel = Pick(meta.Strings("sources"), "个人笔记");
            var nature = Pick(meta.Strings("natures"), "事实");
            var target = Choices(meta.Rows("entities"), "", "自动识别对象");
            var fetch = Check("读取公开 HTTPS 正文");
            var split = Check("每行单独入库");
            var pdfFrom = Input("1");
            var pdfTo = Input("40");
            var files = new List<Attachment>();
            var list = V();
            Action relist = null;
            relist = () =>
            {
                list.Children.Clear();
                foreach (var file in files)
                {
                    var selected = file;
                    list.Children.Add(Below(Col("* a", Text(selected.Name, 13, Accent),
                                                Square("close", "移除附件",
                                                       () =>
                                                       {
                                                           files.Remove(selected);
                                                           relist();
                                                           return Done();
                                                       })),
                                            5));
                }
            };
            Action addImage = () =>
            {
                if (!Clipboard.ContainsImage())
                    throw new NoticeException("剪贴板里没有图片。文字可以直接粘贴到正文。");
                using (var bytes = new MemoryStream())
                {
                    var img = new PngBitmapEncoder();
                    img.Frames.Add(BitmapFrame.Create(Clipboard.GetImage()));
                    img.Save(bytes);
                    files.Add(new Attachment { Name = "剪贴板截图.png", ClipboardImage = bytes.ToArray() });
                }
                relist();
            };
            Action<string[]> addPaths = paths =>
            {
                foreach (var path in paths)
                    if (!files.Any(f => f.FilePath == path))
                        files.Add(new Attachment { Name = Path.GetFileName(path), FilePath = path });
                relist();
            };
            var pick = Btn(
                "选择文件",
                () =>
                {
                    var chooser =
                        new FileDialog { Multiselect = true,
                                         Filter = "支持的资料|*.png;*.jpg;*.jpeg;*.bmp;*.webp;*.pdf;*.docx;*." +
                                                  "xlsx;*.csv;*.tsv;*.md;*.txt;*.log;*.json|所有文件|*.*" };
                    if (chooser.ShowDialog(Front) == true)
                        addPaths(chooser.FileNames);
                    return Done();
                },
                "", "upload");
            var paste = Btn("粘贴截图", () =>
                                        {
                                            addImage();
                                            return Done();
                                        });
            var input = V(Below(Col("* a", Text("粘贴原文、聊天记录或看房笔记", 14, Dark, true), split), 9),
                          Below(text, 10),
                          Below(Col("a a *", RightGap(pick), RightGap(paste, 14),
                                    Copy("也可拖放图片、PDF、Word、表格或文本", 12)),
                                10),
                          list, Below(Col("* a", RightGap(url, 15), fetch), 5),
                          Below(Copy("可选来源链接。网页读取仅适用于有权访问的公开内容。", 12), 16));
            input.AllowDrop = true;
            text.AllowDrop = false;
            input.PreviewDragOver += (o, e) =>
            {
                if (e.Data.GetDataPresent(DataFormats.FileDrop))
                {
                    e.Effects = DragDropEffects.Copy;
                    e.Handled = true;
                }
            };
            input.PreviewDrop += (o, e) =>
            {
                if (e.Data.GetDataPresent(DataFormats.FileDrop))
                {
                    addPaths((string[])e.Data.GetData(DataFormats.FileDrop));
                    e.Handled = true;
                }
            };
            text.PreviewKeyDown += (o, e) =>
            {
                if (e.Key == Key.V && Keyboard.Modifiers == ModifierKeys.Control && Clipboard.ContainsImage())
                {
                    e.Handled = true;
                    try
                    {
                        addImage();
                    }
                    catch (Exception ex)
                    {
                        Report(ex);
                    }
                }
            };
            var more = V(Col("* *", RightGap(Field("标题 · 可自动提取", title)),
                             Field("来源链 · 转发填相同标识", origin)),
                         Col("* *", RightGap(Field("资料渠道", channel)), Field("归属对象", target)),
                         Col("* *", RightGap(Field("PDF 起始页", pdfFrom)), Field("PDF 结束页", pdfTo)),
                         Below(Copy("Excel 和 CSV 以首行作表头逐行导入，纯文本可选择逐行拆分。单个文件最大 " +
                                        "40 MB，每批不超过 5,000 份资料。",
                                    12)));
            var fold = new Expander { Header = "补充来源、对象与 PDF 页码", Content = MarginOf(more, 0, 15),
                                      Foreground = Ink(Main) };
            var read = Check("按已授权的连接理解新正文 · " + meta.S("provider"), meta.S("auto") != "");
            var exclude = Check("禁止语言模型读取这批正文，包括以后的跨资料研判");
            var route =
                meta.S("auto") == ""
                    ? (UIElement)V(
                          Below(Copy("后端会自动完成语义索引和本地提取。语言模型需在设置中授权。", 12), 5),
                          exclude)
                    : V(read, Copy("勾选后会向该连接发送正文及必要上下文。取消勾选会阻止语言模型读取这批正文" +
                                       "，包括以后的跨资料研判。",
                                   12));
            var body =
                V(input,
                  Col("1.2* 1* 1*", RightGap(Field("资料来源", source)), RightGap(Field("内容性质", nature)),
                      Field("自定义标签", tags)),
                  Col("* *", RightGap(Field("资料日期 · 不确定可清空", date)), Field("有效至 · 可留空", until)),
                  Below(fold, 14), Box(route, Paper, 13, 8, Clear));
            string notice = "";
            bool saved = await Form(
                "收集资料", body, "保存并分析",
                async () =>
                {
                    int from, to;
                    if (!Int32.TryParse(pdfFrom.Text, out from) || !Int32.TryParse(pdfTo.Text, out to))
                        throw new NoticeException("请填写有效的 PDF 页码。");
                    var attachments = await Task.Run(() => files.Select(f => f.Send(from, to)).ToArray());
                    var result = await session.Apply("collect", new {
                        text = text.Text, title = title.Text, source = source.Text, channel = channel.Text,
                        nature = nature.Text, origin = origin.Text, url = url.Text.Trim(), date = date.Text,
                        until = until.Text, tags = tags.Text, target = Selected(target),
                        fetch = fetch.IsChecked == true, localOnly = exclude.IsChecked == true,
                        split = split.IsChecked == true, files = attachments,
                        read = read.IsChecked == true ? "auto" : "off", mode = meta.S("auto")
                    });
                    notice = result.S("notice");
                },
                734, 775, "新观测默认待核实。");
            if (saved)
            {
                pageOffset = 0;
                mode = "自动";
                await Reload(notice, "board");
            }
        }
    }
}
