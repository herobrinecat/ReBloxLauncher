using System;
using System.Drawing;
using System.Windows.Forms;

namespace ReBloxLauncher
{
    public class TabControlExtra : TabControl
    {
        protected override void WndProc(ref Message m)
        {
            base.WndProc(ref m);
            if (m.Msg == 0x0014)
            {
                using (Graphics g = Graphics.FromHdc(m.WParam))
                using (SolidBrush back = new SolidBrush(Parent.BackColor))
                    g.FillRectangle(back, ClientRectangle);

                m.Result = (IntPtr)1;
                return;
            }

            if (m.Msg != 0x00F || TabCount == 0) return;

            using (Graphics g = Graphics.FromHwnd(Handle))
            using (SolidBrush background = new SolidBrush(Parent.BackColor))
            {
                Rectangle page = DisplayRectangle;
                page.Inflate(4, 4);
                Frame(g, background, page, 4);
            }

        }

        private static void Frame(Graphics g, Brush b, Rectangle r, int t)
        {
            g.FillRectangle(b, r.X, r.Y, r.Width, t);
            g.FillRectangle(b, r.X, r.Bottom - t, r.Width, t);
            g.FillRectangle(b, r.X, r.Y, t, r.Height);
            g.FillRectangle(b, r.Right - t, r.Y, t, r.Height);
        }
    }
}
