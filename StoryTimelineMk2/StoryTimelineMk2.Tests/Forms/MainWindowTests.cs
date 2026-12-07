using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The landing page, as built before anything is shown, now on WebViewForm: the same title, size
/// and dark frames as before the move, placed by Windows until it has a place of its own, taking no
/// drops, its page index.html with nothing after it. Found by name from the timeline window.
/// </summary>
public class MainWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsABorderlessWindowAroundOneBrowserPlacedByWindows()
    {
        using var form = new f_Main();

        Assert.Equal("Story Timeline Mk2", form.Text);
        Assert.Equal("f_Main", form.Name);   // MessageRouter and f_Timeline look it up by this
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.WindowsDefaultLocation, form.StartPosition);
        Assert.Equal(new Size(1013, 740), form.ClientSize);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.False(browser.AllowExternalDrop);
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, form.BackColor);
        Assert.Equal("", form.Query);
        Assert.Null(form.ContextAction);
    }

    [Fact]
    public void WithNoPageThereIsNothingToGoBackTo()
    {
        // f_Timeline ends the app instead of showing a dead landing page.
        using var form = new f_Main();
        Assert.False(form.Reload());
    }

    [Fact]
    public void ClosingItBeforeItIsShownStillEndsTheApp()
    {
        // A failed start closes the hidden window; AppStartupContext ends the app on FormClosed.
        using var form = new f_Main();
        _ = form.Handle;
        bool closed = false;
        form.FormClosed += (_, _) => closed = true;
        form.Close();
        Assert.True(closed);
    }
}
