using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The map's "Who is where" window, as built before anything is shown, now on WebViewForm: the same
/// title, size and dark frames as before the move, placed by hand (where it was left, or down the
/// map screen's right edge), and no drops from outside.
/// </summary>
public class MapCastWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsABorderlessWindowAroundOneBrowserThatPlacesItself()
    {
        using var form = new f_MapCast();

        Assert.Equal("Who is where", form.Text);
        Assert.Equal("f_MapCast", form.Name);
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.Manual, form.StartPosition);
        Assert.Equal(new Size(380, 760), form.ClientSize);
        Assert.True(form.ActivateOnShow);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.False(browser.AllowExternalDrop);
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, form.BackColor);
    }

    [Fact]
    public void ThePageIsToldItsTimeline()
    {
        using var form = new f_MapCast { TimelineId = 3 };
        Assert.Equal("?timelineId=3", form.Query);
    }
}
