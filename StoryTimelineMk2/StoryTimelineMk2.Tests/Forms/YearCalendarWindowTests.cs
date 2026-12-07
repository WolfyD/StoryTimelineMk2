using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using StoryTimelineMk2.Forms;

namespace StoryTimelineMk2.Tests.Forms;

/// <summary>
/// The year calendar's window, as built before anything is shown, now on WebViewForm: the same
/// promises as before the move (title, size, dark frames), and placed by hand rather than centred,
/// because it opens where it was last left.
/// </summary>
public class YearCalendarWindowTests
{
    private static readonly Color Navy = Color.FromArgb(15, 23, 42);

    [Fact]
    public void ItIsABorderlessWindowAroundOneBrowserThatPlacesItself()
    {
        using var form = new f_YearCalendar();

        Assert.Equal("Year Calendar", form.Text);
        Assert.Equal("f_YearCalendar", form.Name);
        Assert.Equal(FormBorderStyle.None, form.FormBorderStyle);
        Assert.Equal(FormStartPosition.Manual, form.StartPosition);
        Assert.Equal(new Size(720, 640), form.ClientSize);
        var browser = Assert.Single(form.Controls.OfType<WebView2>());
        Assert.Equal(DockStyle.Fill, browser.Dock);
        Assert.Equal(Navy, browser.DefaultBackgroundColor);
        Assert.Equal(Navy, form.BackColor);
    }

    [Fact]
    public void ThePageIsToldTheTimelineAndOnlyTheCalendarAndYearItWasGiven()
    {
        using var form = new f_YearCalendar { TimelineId = 4 };
        Assert.Equal("?timelineId=4", form.Query);
        form.CalendarId = "";
        Assert.Equal("?timelineId=4", form.Query);
        form.CalendarId = "a b&c";
        Assert.Equal("?timelineId=4&calendarId=a%20b%26c", form.Query);
        form.Year = -120;
        Assert.Equal("?timelineId=4&calendarId=a%20b%26c&year=-120", form.Query);
        form.CalendarId = null;
        form.Year = 0;
        Assert.Equal("?timelineId=4&year=0", form.Query);
    }
}
