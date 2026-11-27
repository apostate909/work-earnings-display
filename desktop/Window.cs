using System;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class LedgerWindow : Form
{
    private const string AppName = "上班收益显示器";
    private const int CalculateClient = 0x0083;
    private const int HitTest = 0x0084;
    private const int PaintFrame = 0x0085;
    private const int ActivateFrame = 0x0086;
    private const int HitClient = 1;
    private const int HitCaption = 2;
    private const int ResizeGrip = 6;
    private const int NonClientRenderingPolicy = 2;
    private const int DisableNonClientRendering = 1;

    private static readonly string DataFolder = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ShiftLedger");
    private static readonly string WindowSizePath = Path.Combine(DataFolder, "window-size.txt");

    private readonly string page = FindPage();
    private readonly WebView2 web = new WebView2();
    private readonly CaptionBar caption = new CaptionBar();
    private readonly ToolbarButton settings = new ToolbarButton("panel", "打开设置", DockStyle.Left);
    private readonly ToolbarButton themeButton = new ToolbarButton("sun", "浅色模式", DockStyle.Right);
    private readonly ToolbarButton pin = new ToolbarButton("pin", "窗口置顶", DockStyle.Right);
    private readonly Button minimize = CaptionButton("\uE921", "最小化");
    private readonly Button maximize = CaptionButton("\uE922", "最大化");
    private readonly Button close = CaptionButton("\uE8BB", "关闭");
    private readonly ToolTip hints = new ToolTip();
    private bool wasMaximized;
    private Size lastNormalSize;

    private static string FindPage()
    {
        string folder = AppDomain.CurrentDomain.BaseDirectory;
        string packagedPage = Path.Combine(folder, "ui", "index.html");
        string pagePath = File.Exists(packagedPage) ? packagedPage : Path.Combine(folder, "..", "index.html");
        return new Uri(Path.GetFullPath(pagePath)).AbsoluteUri;
    }

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new LedgerWindow());
    }

    private LedgerWindow()
    {
        Text = AppName;
        AutoScaleMode = AutoScaleMode.Dpi;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(560, 620);
        MinimumSize = new Size(342, 250);
        // Keep the resize edges outside the embedded browser's input surface.
        Padding = new Padding(ResizeGrip);
        SetStyle(ControlStyles.ResizeRedraw, true);

        web.Dock = DockStyle.Fill;
        caption.Dock = DockStyle.Top;
        caption.Height = 32;
        caption.Controls.Add(settings);
        caption.Controls.Add(themeButton);
        caption.Controls.Add(pin);
        caption.Controls.Add(minimize);
        caption.Controls.Add(maximize);
        caption.Controls.Add(close);
        Controls.Add(web);
        Controls.Add(caption);
        foreach (Control button in caption.Controls) hints.SetToolTip(button, button.AccessibleName);

        settings.Click += (sender, args) => SendToPage("settings:toggle");
        themeButton.Click += (sender, args) => SendToPage("theme:toggle");
        pin.Click += (sender, args) => SendToPage("pin:toggle");
        minimize.Click += (sender, args) => WindowState = FormWindowState.Minimized;
        maximize.Click += (sender, args) =>
        {
            WindowState = WindowState == FormWindowState.Maximized
                ? FormWindowState.Normal : FormWindowState.Maximized;
        };
        close.Click += (sender, args) => Close();
        Resize += (sender, args) =>
        {
            bool maximized = WindowState == FormWindowState.Maximized;
            if (WindowState != FormWindowState.Minimized) wasMaximized = maximized;
            if (WindowState == FormWindowState.Normal) lastNormalSize = Size;
            Padding = new Padding(maximized ? 0 : ResizeGrip);
            maximize.Text = maximized ? "\uE923" : "\uE922";
            SetButtonName(maximize, maximized ? "还原" : "最大化");
        };
        ApplyTheme(false);
        lastNormalSize = Size;
        RestoreWindowSize(WindowSizePath);
        Shown += Initialize;
    }

    private void RestoreWindowSize(string path)
    {
        try
        {
            string[] saved = File.ReadAllText(path).Split(' ');
            int width, height;
            if (saved.Length != 3 || !Int32.TryParse(saved[0], out width) ||
                !Int32.TryParse(saved[1], out height) || width <= 0 || height <= 0) return;

            Size available = Screen.FromPoint(Cursor.Position).WorkingArea.Size;
            Size = new Size(
                Math.Max(MinimumSize.Width, Math.Min(width, available.Width)),
                Math.Max(MinimumSize.Height, Math.Min(height, available.Height)));
            lastNormalSize = Size;
            if (saved[2] == "maximized")
            {
                wasMaximized = true;
                WindowState = FormWindowState.Maximized;
            }
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }

    protected override void OnFormClosing(FormClosingEventArgs args)
    {
        base.OnFormClosing(args);
        if (!args.Cancel) SaveWindowSize(WindowSizePath);
    }

    private void SaveWindowSize(string path)
    {
        Size size = WindowState == FormWindowState.Normal ? Size : lastNormalSize;
        string state = WindowState == FormWindowState.Maximized ||
            (WindowState == FormWindowState.Minimized && wasMaximized) ? "maximized" : "normal";
        string temporary = path + "." + Guid.NewGuid().ToString("N");
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllText(temporary, String.Format(CultureInfo.InvariantCulture,
                "{0} {1} {2}", size.Width, size.Height, state));
            if (File.Exists(path)) File.Replace(temporary, path, null);
            else File.Move(temporary, path);
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        finally
        {
            try { File.Delete(temporary); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) hints.Dispose();
        base.Dispose(disposing);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            const int resizable = 0x00040000;
            const int systemMenu = 0x00080000;
            const int minimizeBox = 0x00020000;
            const int maximizeBox = 0x00010000;
            CreateParams parameters = base.CreateParams;
            parameters.Style |= resizable | systemMenu | minimizeBox | maximizeBox;
            return parameters;
        }
    }

    protected override void OnHandleCreated(EventArgs args)
    {
        base.OnHandleCreated(args);
        int policy = DisableNonClientRendering;
        DwmSetWindowAttribute(Handle, NonClientRenderingPolicy, ref policy, sizeof(int));
    }

    protected override void WndProc(ref Message message)
    {
        // The themed client area paints the whole frame, including during activation.
        if (message.Msg == PaintFrame)
        {
            message.Result = IntPtr.Zero;
            return;
        }
        if (message.Msg == ActivateFrame)
        {
            message.LParam = new IntPtr(-1);
            base.WndProc(ref message);
            return;
        }
        if (message.Msg == CalculateClient)
        {
            if (IsZoomed(message.HWnd) && message.LParam != IntPtr.Zero)
            {
                var proposed = (NativeRectangle)Marshal.PtrToStructure(message.LParam, typeof(NativeRectangle));
                Rectangle bounds = Rectangle.FromLTRB(proposed.Left, proposed.Top, proposed.Right, proposed.Bottom);
                Rectangle workArea = Screen.FromRectangle(bounds).WorkingArea;
                Marshal.StructureToPtr(new NativeRectangle(workArea), message.LParam, false);
            }
            message.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref message);
        if (message.Msg == HitTest && message.Result.ToInt32() == HitClient && caption != null)
        {
            Point point = ScreenPoint(message);
            int resize = ResizeHit(PointToClient(point));
            if (resize != HitClient) message.Result = (IntPtr)resize;
            else if (caption.ClientRectangle.Contains(caption.PointToClient(point)) && !caption.IsOverButton(point))
                message.Result = (IntPtr)HitCaption;
        }
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool IsZoomed(IntPtr window);

    private int ResizeHit(Point point)
    {
        if (WindowState != FormWindowState.Normal) return HitClient;
        bool left = point.X < ResizeGrip;
        bool right = point.X >= ClientSize.Width - ResizeGrip;
        if (point.Y < ResizeGrip) return left ? 13 : right ? 14 : 12;
        if (point.Y >= ClientSize.Height - ResizeGrip) return left ? 16 : right ? 17 : 15;
        return left ? 10 : right ? 11 : HitClient;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativeRectangle
    {
        internal int Left, Top, Right, Bottom;

        internal NativeRectangle(Rectangle rect)
        {
            Left = rect.Left;
            Top = rect.Top;
            Right = rect.Right;
            Bottom = rect.Bottom;
        }
    }

    private static Point ScreenPoint(Message message)
    {
        long position = message.LParam.ToInt64();
        return new Point((short)position, (short)(position >> 16));
    }

    private async void Initialize(object sender, EventArgs args)
    {
        try
        {
            CoreWebView2Environment.SetLoaderDllFolderPath(Path.Combine(
                AppDomain.CurrentDomain.BaseDirectory, Environment.Is64BitProcess ? "x64" : "x86"));
            string profile = Path.Combine(DataFolder, "WebView2");
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(
                userDataFolder: profile);
            await web.EnsureCoreWebView2Async(environment);
            web.CoreWebView2.Settings.IsStatusBarEnabled = false;
            web.CoreWebView2.Settings.IsSwipeNavigationEnabled = false;
            web.CoreWebView2.NavigationStarting += (source, navigation) =>
            {
                navigation.Cancel = !String.Equals(navigation.Uri, page, StringComparison.Ordinal);
            };
            web.CoreWebView2.NewWindowRequested += (source, request) => request.Handled = true;
            web.CoreWebView2.WebMessageReceived += (source, message) =>
            {
                if (message.Source == page) HandlePageAction(message.TryGetWebMessageAsString());
            };
            web.CoreWebView2.Navigate(page);
        }
        catch (Exception error)
        {
            if (IsDisposed) return;
            MessageBox.Show(this, "无法打开桌面窗口。请检查 Microsoft Edge WebView2 Runtime。\n\n" + error.Message,
                AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private void HandlePageAction(string action)
    {
        if (action == "theme:light" || action == "theme:dark") ApplyTheme(action == "theme:light");
        if (action == "settings:open" || action == "settings:closed")
        {
            settings.Selected = action == "settings:open";
            SetButtonName(settings, settings.Selected ? "关闭设置" : "打开设置");
            settings.Invalidate();
        }
        if (action == "pin:on" || action == "pin:off")
        {
            TopMost = action == "pin:on";
            pin.Selected = TopMost;
            SetButtonName(pin, TopMost ? "取消置顶" : "窗口置顶");
            pin.Invalidate();
        }
    }

    private void SetButtonName(Control button, string name)
    {
        button.AccessibleName = name;
        hints.SetToolTip(button, name);
    }

    private void SendToPage(string message)
    {
        if (web.CoreWebView2 == null) return;
        web.Focus();
        web.CoreWebView2.PostWebMessageAsString(message);
    }

    private void ApplyTheme(bool light)
    {
        Color background = ColorTranslator.FromHtml(light ? "#F8F7FA" : "#171719");
        Color foreground = ColorTranslator.FromHtml(light ? "#262330" : "#F1EFF5");
        Color muted = ColorTranslator.FromHtml(light ? "#625B71" : "#A4A1AD");
        Color hover = ColorTranslator.FromHtml(light ? "#E3DEED" : "#303036");
        BackColor = background;
        caption.BackColor = background;
        caption.ForeColor = muted;
        web.DefaultBackgroundColor = background;
        themeButton.Icon = light ? "moon" : "sun";
        SetButtonName(themeButton, light ? "深色模式" : "浅色模式");
        foreach (ToolbarButton button in new[] { settings, themeButton, pin })
        {
            button.BackColor = background;
            button.ForeColor = muted;
            button.Hover = hover;
            button.Accent = ColorTranslator.FromHtml(light ? "#5C43B2" : "#B6A8FF");
            button.Invalidate();
        }
        foreach (Button button in new[] { minimize, maximize, close })
        {
            button.BackColor = background;
            button.ForeColor = foreground;
            button.FlatAppearance.MouseOverBackColor = hover;
            button.FlatAppearance.MouseDownBackColor = hover;
        }
        close.FlatAppearance.MouseOverBackColor = ColorTranslator.FromHtml(light ? "#F7DDE4" : "#592D39");
        close.FlatAppearance.MouseDownBackColor = close.FlatAppearance.MouseOverBackColor;
        caption.Invalidate();
    }

    private static Button CaptionButton(string icon, string name)
    {
        var button = new Button
        {
            Text = icon,
            AccessibleName = name,
            Dock = DockStyle.Right,
            Width = 42,
            FlatStyle = FlatStyle.Flat,
            Font = new Font("Segoe MDL2 Assets", 9),
            UseVisualStyleBackColor = false,
        };
        button.FlatAppearance.BorderSize = 0;
        return button;
    }

    private sealed class CaptionBar : Panel
    {
        internal CaptionBar()
        {
            DoubleBuffered = true;
            SetStyle(ControlStyles.ResizeRedraw, true);
            Font = new Font("Microsoft YaHei UI", 9);
        }

        protected override void WndProc(ref Message message)
        {
            if (message.Msg == HitTest && !IsOverButton(ScreenPoint(message)))
            {
                message.Result = (IntPtr)(-1); // Let the window handle dragging on blank space.
                return;
            }
            base.WndProc(ref message);
        }

        internal bool IsOverButton(Point screenPoint)
        {
            Point point = PointToClient(screenPoint);
            foreach (Control button in Controls)
            {
                if (button.Bounds.Contains(point)) return true;
            }
            return false;
        }

        protected override void OnPaint(PaintEventArgs args)
        {
            base.OnPaint(args);
            TextRenderer.DrawText(args.Graphics, AppName, Font, new Rectangle(35, 0, Math.Max(0, Width - 224), Height),
                ForeColor, TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis);
        }
    }

    private sealed class ToolbarButton : Button
    {
        internal string Icon { get; set; }
        internal bool Selected { get; set; }
        internal Color Hover { get; set; }
        internal Color Accent { get; set; }
        private bool hovered;

        internal ToolbarButton(string icon, string name, DockStyle dock)
        {
            Icon = icon;
            AccessibleName = name;
            Dock = dock;
            Width = 31;
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            UseVisualStyleBackColor = false;
            MouseEnter += (sender, args) => { hovered = true; Invalidate(); };
            MouseLeave += (sender, args) => { hovered = false; Invalidate(); };
        }

        protected override void OnPaint(PaintEventArgs args)
        {
            base.OnPaint(args);
            Graphics g = args.Graphics;
            g.Clear(BackColor);
            if (hovered || Selected)
            {
                using (var brush = new SolidBrush(Hover))
                    g.FillRectangle(brush, 2, 3, Width - 4, Height - 6);
            }
            if (Focused && ShowFocusCues)
                ControlPaint.DrawFocusRectangle(g, new Rectangle(2, 3, Width - 4, Height - 6));
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            g.TranslateTransform((Width - 14) / 2f, (Height - 14) / 2f);
            using (var pen = new Pen(Selected ? Accent : ForeColor, 1.2f))
            {
                if (Icon == "panel")
                {
                    g.DrawRectangle(pen, 1, 2, 12, 10);
                    g.DrawLine(pen, 5, 2, 5, 12);
                }
                else if (Icon == "pin")
                {
                    g.DrawLines(pen, new[] { new Point(4, 1), new Point(10, 1), new Point(9, 5),
                        new Point(12, 8), new Point(2, 8), new Point(5, 5), new Point(4, 1) });
                    g.DrawLine(pen, 7, 8, 7, 13);
                }
                else if (Icon == "moon")
                {
                    g.DrawArc(pen, 1, 1, 12, 12, 25, 250);
                    g.DrawArc(pen, 5, 0, 9, 9, 40, 135);
                }
                else
                {
                    g.DrawEllipse(pen, 4, 4, 6, 6);
                    for (int angle = 0; angle < 360; angle += 45)
                    {
                        double radians = angle * Math.PI / 180;
                        float x = (float)Math.Cos(radians);
                        float y = (float)Math.Sin(radians);
                        g.DrawLine(pen, 7 + x * 5, 7 + y * 5, 7 + x * 7, 7 + y * 7);
                    }
                }
            }
            g.ResetTransform();
        }
    }
}
