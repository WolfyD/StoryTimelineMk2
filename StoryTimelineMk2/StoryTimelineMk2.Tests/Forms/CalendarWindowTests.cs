using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The calendar editor's window, as built before anything is shown: what docs/04-windows-host.md
/// promises must not change when the host's boilerplate moves (title, size, the dark frames).
/// </summary>
public class CalendarWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void TheEditorIsABorderlessWindowAroundOneBrowser()
    {
        using var form = new f_Calendar();

        Assert.Equal("Calendar Editor", form.Text);
        Assert.Equal("f_Calendar", form.Name);
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.CenterScreen, form.StartPosition);
        Assert.Equal(new Size(1060, 820), form.ClientSize);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.True(browser.AllowExternalDrop);
        // Dark until the theme's colours arrive with the handle: no white frame (migraine rule).
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, browser.BackColor);
        Assert.Equal(Navy, form.BackColor);
    }

    [Fact]
    public void ACalendarIsAskedForByItsIdAndANewOneByNone()
    {
        using var form = new f_Calendar();
        Assert.Equal("", form.Query);
        form.CalendarId = "";
        Assert.Equal("", form.Query);
        form.CalendarId = "a b&c";
        Assert.Equal("?calendarId=a%20b%26c", form.Query);
    }

    [Fact]
    public void ThePageComesFromTheBuiltFilesWhenTheyShipAndFromViteWhileDeveloping()
    {
        Assert.Equal("https://app.local/calendar.html?calendarId=x", WebViewForm.PageUrl("calendar.html", "?calendarId=x", built: true));
        Assert.Equal("http://localhost:5173/calendar.html", WebViewForm.PageUrl("calendar.html", "", built: false));
    }
}
