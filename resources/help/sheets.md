---
title: Sheets
description: Work with numbers and lists in spreadsheets, with formulas, formatting, charts, filters, pivot tables, protected ranges, and Excel and CSV files.
section: Apps
order: 3
---

Sheets is MegaWerk's spreadsheet app. Use it for budgets, lists, plans and anything with numbers. It has more than 400 functions, charts and pivot tables, and several people can work in the same spreadsheet at once. Every spreadsheet is saved in [Drive](drive) as you work.

![A spreadsheet open in Sheets, with the menu bar, toolbar, formula bar and a sheet tab at the bottom](sheets-editor.webp)

A spreadsheet has:

- the **title** (click it to rename), a star, and the save status, such as **Saved to Drive**
- the menu bar: **File**, **Edit**, **View**, **Insert**, **Format** and **Data**
- the toolbar, with undo and redo, paint format, number formats, fonts, colours, borders, merging, alignment, wrapping, rotation and the Σ functions menu
- the **name box** (showing the selected cell, such as **A1**) and the **formula bar** (fx)
- the grid of cells
- at the bottom, the sheet tabs, and the sum of the selected cells

## Create a spreadsheet

Open Sheets from the app launcher. The home page has **Start a new spreadsheet** and your **Recent spreadsheets**, each with the top-left of its first sheet as a thumbnail.

![The Sheets home page, with Blank spreadsheet and the recent Budget 2026 spreadsheet](sheets-home.webp)

- Click **Blank spreadsheet**.
- Or, in Drive, click **New** → **Spreadsheet** to make one in the folder you're in.
- Inside a spreadsheet, choose **File** → **New spreadsheet**.

Find a spreadsheet with **Search spreadsheets** at the top of the home page, or go to Drive with **File** → **Open from Drive**.

To rename a spreadsheet, click its title and type. Click the star next to the title to star it. The owner can delete it with **File** → **Move to trash**.

A new sheet has 1,000 rows and 26 columns (A to Z). To add rows at the bottom, scroll down and use **Add … more rows at the bottom**. A sheet can grow to 50,000 rows and 702 columns (up to column ZZ).

## Enter and edit data

- Click a cell and start typing to replace what's in it. Press Enter to go down, or Tab to go right.
- Press F2 or Enter, or double-click a cell, to edit what's already in it. Press Esc to cancel your changes.
- While editing, Shift+Enter and Shift+Tab finish and move up or left instead.
- Press Delete to clear the selected cells, or use **Edit** → **Delete values**.
- Type a cell or range in the name box (for example `B3` or `A1:C4`) and press Enter to jump to it.

Sheets recognises what you type: `25%` becomes a percentage, `€ 12,50` a currency amount, and dates like `5-11-2026` a date.

### Select cells

- Click a cell, or drag over several.
- Shift-click to extend the selection.
- Click a row number or column letter to select the whole row or column.
- Press ⌘A (Ctrl+A) to select everything.
- ⌘ + an arrow key (Ctrl + arrow) jumps to the edge of the data.

When you select cells with numbers, the bottom right shows their sum (**Sum:** …).

### Copy, cut and paste

Use ⌘C, ⌘X and ⌘V (Ctrl on Windows and Linux), or right-click and choose **Copy** or **Cut**. Within MegaWerk, formulas and formatting come along, and pasted formulas adjust their references to where they land. When you paste into another app, the cells are pasted as tab-separated text.

**Edit** → **Paste special** gives you:

- **Values only** (⌘⇧V): just the values, no formulas or formatting
- **Format only** (⌘⌥V): just the formatting

Browsers only allow pasting from the keyboard, so use ⌘V rather than a menu.

### Fill cells by dragging

Select one or more cells and drag the small square at the bottom right corner of the selection (the fill handle) in any direction:

- A single value is repeated.
- Number series carry on (1, 2, 3…), as do counters like "Item 1", "Item 2".
- Dates continue by their step, and weekdays and month names carry on in the style you typed them.
- Formulas are copied with their relative references moved along.

Double-click the fill handle to fill down as far as the data next to it goes.

### Undo and redo

Press ⌘Z to undo and ⌘Y to redo, or use the toolbar or the **Edit** menu. Each edit is one step.

## Use formulas and functions

Start a cell with `=` to write a formula, for example `=B2*1.21` or `=SUM(B2:E2)`. Sheets has more than 400 functions, including SUM, AVERAGE, IF, VLOOKUP, COUNTIF and many more.

As you type:

- Sheets suggests functions. Press Tab or Enter to take the suggestion.
- A hint shows the function's arguments, with the one you're typing in bold.
- Click or drag over cells to put their reference in the formula.
- Each range the formula refers to is outlined in its own colour.
- Missing closing brackets are added when you press Enter.

To refer to another sheet, put its name in front, like `=Budget!B6`. If a formula goes wrong, the cell shows an error value such as `#REF!` or `#DIV/0!`.

For a quick total, select cells and use the **Σ** menu in the toolbar: **SUM**, **AVERAGE**, **COUNT**, **MAX** or **MIN**.

### Sparklines

The SPARKLINE function draws a tiny chart inside a cell. For example `=SPARKLINE(B2:E2)` draws a line, and `=SPARKLINE(B2:E2, {"charttype","column";"color","red"})` draws red columns. Chart types are line, column, bar and win/loss.

## Rows, columns and sheets

### Insert and delete rows and columns

Select cells and use the **Insert** menu (rows above or below, columns left or right), or right-click a cell or a row or column heading. To delete, use **Edit** → **Delete row** / **Delete column**, or right-click. Formulas everywhere in the spreadsheet are rewritten to follow; a formula that pointed at deleted cells shows `#REF!`.

### Resize rows and columns

Drag the border between two column letters to make a column wider or narrower. Drag the border under a row number to set a row's height, and double-click it to fit the row to its contents again. Rows grow by themselves for bigger text and wrapped text.

### Freeze rows and columns

Choose **View** → **Freeze** and pick **1 row**, **2 rows** or **Up to row** … (the row you're in), and the same for columns. Frozen rows and columns stay in place while you scroll. Choose **No rows** or **No columns** to unfreeze.

### Work with sheets

A spreadsheet can have several sheets, shown as tabs at the bottom.

- Click **Add sheet** (+) to add one.
- Click **All sheets** (the list icon) to see every sheet, including hidden ones, and go to one.
- Click the arrow on a tab for **Rename**, **Duplicate**, **Change colour**, **Hide sheet**, **Move left**, **Move right** and **Delete**. You can also drag tabs to reorder them.

When you rename a sheet, every formula, rule and dropdown that refers to it is updated.

## Format cells

### Number formats

Use the toolbar buttons for **Format as currency** (€), **Format as percent** (%), and **Decrease decimal places** / **Increase decimal places**. **More formats** (123) and **Format** → **Number** give you:

- **Automatic**, **Number**, **Percent**, **Scientific**
- **Currency**: €, $, £, CHF, ¥, kr and zł
- **Date**, **Time**, **Date time** and **Duration**
- **Plain text**
- **Custom number format…**: type a pattern in the usual spreadsheet format language (for example `#,##0.00;[Red]-#,##0.00`) and see a live **Preview** before you click **Apply**.

### Text and colours

With cells selected, use the toolbar or the **Format** menu:

- **Font** (Arial, Courier New, Georgia, Times New Roman, Trebuchet MS or Verdana) and **Font size**
- **Bold** (⌘B), **Italic** (⌘I), **Underline** (⌘U), **Strikethrough** (⌘⇧X)
- **Text color** and **Fill color**
- **Horizontal align** (left, centre, right) and **Vertical align** (top, middle, bottom)
- **Text wrapping**: **Overflow** (into empty cells next to it), **Wrap** or **Clip**
- **Text rotation**: **Tilt up**, **Tilt down**, **Stack vertically**, **Rotate up** or **Rotate down**

### Borders

Click **Borders** in the toolbar. Choose **All borders**, **Inner borders**, **Horizontal borders**, **Vertical borders**, **Outer borders**, one side, or **Clear borders**. Pick a **Border colour** and a **Border style** (thin, medium, thick, dashed, dotted or double) first.

### Merge cells

Select cells and click **Merge cells** in the toolbar: **Merge all**, **Merge vertically**, **Merge horizontally** or **Unmerge**. The value in the top-left cell fills the merged cell.

### Copy formatting

Click a cell, then **Paint format**, then the cells you want to look the same. **Format** → **Clear formatting** (⌘\) removes all formatting from the selection.

### Conditional formatting

Choose **Format** → **Conditional formatting** to colour cells by their value.

- **Single colour**: choose a rule under **Format cells if…**, such as **Is empty**, **Text contains**, **Greater than**, **Is between** or **Custom formula is**, then a **Formatting style** (bold, italic, underline, strikethrough, text colour and fill colour).
- **Colour scale**: cells are shaded from one colour to another by their value, optionally through a **Midpoint**.

Set the range under **Apply to range**. A sheet can have several rules; they follow the cells when rows are inserted or deleted.

### Alternating colours

Choose **Format** → **Alternating colours** to stripe a range. Pick one of the **Default styles** or a **Custom style**, and choose whether it has a **Header** and **Footer** row.

## Sort and filter

### Sort

With a cell selected in the column you want to sort by, use the **Data** menu:

- **Sort sheet by column … A → Z** or **Z → A** sorts the whole sheet.
- **Sort range by column …** sorts just the selected range.
- **Advanced range sorting options** sorts by several columns, and can skip a header row.

Rows move as a whole, and formulas keep pointing at their own row.

### Filter

1. Select a cell in your data and choose **Data** → **Create a filter**.
2. Buttons appear in the header row. Click one to **Filter by values** (tick the ones to show; there's a search box and counts) or **Filter by condition** (text, number or empty). You can also sort A → Z or Z → A from here.

Rows that don't match are hidden for everyone. **Data** → **Remove filter** shows everything again.

### Filter views

A filter view filters the sheet just for you, so others keep seeing it as it is.

1. Choose **Data** → **Filter views** → **Create new filter view** (or **Save as filter view** to keep the filter you have).
2. A dark bar shows the view's name. Set the filters you want.
3. In the bar you can rename, duplicate or delete the view. Close it with **Close filter view**.

Saved views are listed under **Data** → **Filter views**, for everyone who can open the spreadsheet. To share one, open it and copy the address from your browser.

### Data clean-up

- **Data** → **Split text to columns**: splits text at a separator (comma, semicolon, period, space or your own), or **Detect automatically**.
- **Data** → **Data clean-up** → **Remove duplicates**: removes rows with the same values in the columns you choose. The first one stays.
- **Data** → **Data clean-up** → **Trim whitespace**: removes extra spaces.

## Dropdowns, checkboxes and data validation

- **Insert** → **Dropdown** adds a list to pick from. Give each choice a colour if you like.
- **Insert** → **Checkbox** adds tick boxes. Press Space to tick or untick.

**Data** → **Data validation** lets you set rules for what can go in cells: a dropdown from a list or from a range on any sheet, a checkbox (with your own ticked and unticked values), text (contains, is exactly, valid email, valid URL), dates, numbers, or a custom formula. Under **If the data is invalid**, choose **Show a warning** (the cell gets a red corner and a message) or **Reject the input**. Optional help text appears next to the selected cell.

## Charts

1. Select your data, including the header row (or just click inside it).
2. Choose **Insert** → **Chart**.

Sheets picks a chart from your data. The **Chart editor** opens on the right, where you can change:

- **Chart type**: **Column**, **Bar**, **Line**, **Area**, **Combo** (columns and lines), **Pie**, **Scatter** or **Histogram**
- **Data range**, and **Use the first row as headers**
- **Title**, and the horizontal and vertical axis titles
- **Stacking** for column, bar and area charts: **None**, **Standard** or **100%**
- **Legend** position
- **Trendline**
- **Series colours** or **Slice colours**

Drag a chart to move it, and pull its corner to resize it. Click it and press Delete to remove it. Charts follow their data when rows are inserted or deleted, and leave out rows hidden by a filter.

## Pivot tables

A pivot table summarises a lot of data, for example total spending per category per quarter.

1. Select your data, with column names in the first row.
2. Choose **Insert** → **Pivot table**.
3. Check the **Data range**, choose where to **Insert to** (a new sheet or the current one), and click **Create**.
4. In the pivot table editor, add fields to **Rows** and **Columns**, sorted **A → Z** or **Z → A**, and to **Values**, summarised by SUM, COUNTA, COUNT, COUNTUNIQUE, AVERAGE, MAX or MIN.

The result is written into ordinary cells, with grand totals, so formulas and downloads can use it. It updates as the data changes.

## Find and replace

Press ⌘F (Ctrl+F) to find, or ⌘⇧H (Ctrl+Shift+H) or **Edit** → **Find and replace** for more options. Matches are highlighted; step through them with the arrows. Options: **Match case**, **Match entire cell contents**, **Search using regular expressions**, **Also search within formulas** and **All sheets**. Replace one match at a time or all of them.

## Work together

### Share

Click **Share** at the top right to add people or groups as **Viewer**, **Commenter** or **Editor**. See [Share files and folders](drive#share-files-and-folders).

Editors can change everything. Commenters can read and comment. Viewers can only read. Viewers and commenters only get the **File** menu.

When several people have the spreadsheet open, you see changes as they're made, and the cell each person has selected is outlined in their colour.

### Comment on cells

Select a cell and choose **Insert** → **Comment**, right-click and choose **Comment**, or press ⌘⌥M (Ctrl+Alt+M). Editors and commenters can comment.

- A cell with a comment has a marker in its corner. Select it to see the discussion next to it.
- Reply, mention people with @ (they get an email and a notification), and resolve or re-open discussions, as in [Docs](docs#comment-on-a-document).
- Click **Comments** at the top right for a list of every discussion and its cell. Tick **Show resolved** to include resolved ones.

Comments move with their cells when rows and columns are inserted or deleted.

### Protect sheets and ranges

Protection stops people changing parts of a spreadsheet by mistake.

1. Select the cells and choose **Data** → **Protect sheets and ranges**.
2. Click **Protect range** … for the selected cells, or **Protect sheet** … for the whole sheet.
3. Add a **Description** if you like (for example "Totals").
4. Under **Editing**, choose:
    - **Show a warning when editing**: people are asked to confirm before changing it.
    - **Only you (and the owner) can edit**.
    - **Choose who can edit**: tick the people who may change it.
5. Click **Done**.

When someone who isn't allowed tries to change a protected range, their change is taken back and they see a message. People with edit access to the spreadsheet can still change the protections themselves, so use sharing roles for anything that must not change.

## Version history

Choose **File** → **Version history** → **See version history**, or press ⌘⌥⇧H (Ctrl+Alt+Shift+H). Versions are grouped by day, with who edited each. Click one to see every sheet as it was then, with changed cells tinted.

You can **Restore this version** (today's state is saved as a version first, and you can undo it), name a version, or make a copy of it as a new spreadsheet. **File** → **Version history** → **Name current version** names the version you have now. Editors can use version history.

## Import and export

### Open Excel, OpenDocument and CSV files

Upload a .xlsx, .xlsm, .xls, .ods or .csv file to Drive and double-click it (or choose **Open in Sheets**). It opens as a new spreadsheet next to the original, which stays untouched. Values, formulas, formatting, number formats, dates, column widths, merged cells, frozen rows and columns, fonts, borders, row heights, sheet tab colours, hidden sheets, data validation and single-colour conditional formatting come along.

### Import a CSV file into a spreadsheet

Choose **File** → **Import CSV as new sheet** and pick the file. It's added as a new sheet.

### Download

Choose **File** → **Download**:

| Format                                           | What you get                                        |
| ------------------------------------------------ | --------------------------------------------------- |
| **Microsoft Excel (.xlsx)**                      | The whole spreadsheet, with formulas and formatting |
| **OpenDocument (.ods)**                          | The whole spreadsheet                               |
| **PDF (.pdf)**                                   | Opens the print settings (see below)                |
| **Comma-separated values (.csv, current sheet)** | The sheet you're on, as plain values                |
| **Tab-separated values (.tsv, current sheet)**   | The same, separated by tabs                         |

You can also download a spreadsheet as Excel from Drive. Charts aren't included in Excel downloads.

### Print or save as PDF

Choose **File** → **Print** or press ⌘P (Ctrl+P). In **Print settings**, choose:

- what to print: **Current sheet**, **Workbook** or **Selected cells**
- **Paper size** and **Page orientation** (**Portrait** or **Landscape**)
- **Scale**: **Normal (100%)** or **Fit to width**
- **Show gridlines** and **Show row and column headings**

Click **Next** to open your browser's print window. To make a PDF, choose "Save as PDF" there. Prints keep formatting, merged cells, borders and conditional colours.

## Keyboard shortcuts

On Windows and Linux, use Ctrl for ⌘ and Alt for ⌥.

| Action                         | Shortcut     |
| ------------------------------ | ------------ |
| Edit the selected cell         | F2 or Enter  |
| Move down / right after typing | Enter / Tab  |
| Jump to the edge of the data   | ⌘ + arrow    |
| Select everything              | ⌘A           |
| Clear cells                    | Delete       |
| Tick or untick a checkbox      | Space        |
| Bold, italic, underline        | ⌘B · ⌘I · ⌘U |
| Strikethrough                  | ⌘⇧X          |
| Clear formatting               | ⌘\           |
| Paste values only              | ⌘⇧V          |
| Paste format only              | ⌘⌥V          |
| Find                           | ⌘F           |
| Find and replace               | ⌘⇧H          |
| Add a comment                  | ⌘⌥M          |
| Version history                | ⌘⌥⇧H         |
| Undo, redo                     | ⌘Z · ⌘Y      |
| Print                          | ⌘P           |
