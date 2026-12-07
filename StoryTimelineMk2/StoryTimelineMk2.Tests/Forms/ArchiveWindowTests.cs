using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The Archive's window, as built before anything is shown, now on WebViewForm: the same title,
/// size and dark frames as before the move, placed by hand (centred on the timeline when it loads),
/// and no drops from outside, which it has never taken.
/// </summary>
public class ArchiveWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsABorderlessWindowAroundOneBrowserThatTakesNoDrops()
    {
        using var form = new f_Archive();

        Assert.Equal("Archive", form.Text);
        Assert.Equal("f_Archive", form.Name);
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.Manual, form.StartPosition);
        Assert.Equal(new Size(960, 760), form.ClientSize);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.False(browser.AllowExternalDrop);
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, form.BackColor);
    }

    [Fact]
    public void ThePageIsToldItsTimeline()
    {
        using var form = new f_Archive { TimelineId = 7 };
        Assert.Equal("?timelineId=7", form.Query);
    }

    [Fact]
    public void BeforeItsPageIsUpACloseIsNotHeldBackForTheTrash()
    {
        // Nothing can be in the trash yet, so the close goes through rather than asking a page that is not there.
        using var form = new f_Archive();
        _ = form.Handle;   // without one, Close only disposes and raises nothing
        var closed = false;
        form.FormClosed += (_, _) => closed = true;
        form.Close();
        Assert.True(closed);
    }
}
