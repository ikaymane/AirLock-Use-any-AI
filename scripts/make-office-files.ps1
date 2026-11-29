param([string]$Out)
$ErrorActionPreference = 'Stop'
if (Get-Process WINWORD,EXCEL,POWERPNT -ErrorAction SilentlyContinue) { 'Office is open: not touching it'; exit 2 }
New-Item -ItemType Directory -Force $Out | Out-Null
$log = @()

try {
  $w = New-Object -ComObject Word.Application; $w.Visible = $false; $w.DisplayAlerts = 0
  $d = $w.Documents.Add(); $s = $w.Selection
  function Say([string]$t) { $s.TypeText($t) }
  function Plain { $s.Font.Reset(); $s.Range.HighlightColorIndex = 0; $s.Shading.BackgroundPatternColor = -16777216 }
  Say 'Client: Jul'; $s.Font.Bold = 1; Say 'ien Mor'; $s.Font.Bold = 0; Say 'eau, julien.moreau@example.net'; $s.TypeParagraph()
  Say 'Visible before '; $s.Font.Hidden = 1; Say 'SECRETHIDDEN'; $s.Font.Hidden = 0; Say ' after hidden.'; $s.TypeParagraph()
  Say 'White '; $s.Font.Color = 16777215; Say 'SECRETWHITE'; $s.Font.Color = -16777216; Say ' end white.'; $s.TypeParagraph()
  Say 'Tiny '; $s.Font.Size = 1; Say 'SECRETTINY'; $s.Font.Size = 11; Say ' end tiny.'; $s.TypeParagraph()
  Say 'Black '; $st = $s.Start; Say 'SECRETBLACK'; $en = $s.Start; $r = $d.Range($st, $en); $r.Font.Color = 0; $r.HighlightColorIndex = 1; $s.Start = $en; $s.End = $en; Plain; Say ' end black.'; $s.TypeParagraph()
  Plain
  $t = $d.Tables.Add($s.Range, 2, 3); $t.Borders.Enable = 1
  $vals = @('Nom','Email','Ville','Ana Ruiz','ana.ruiz@example.net','Lyon')
  for ($i = 0; $i -lt 6; $i++) { $t.Cell([math]::Floor($i / 3) + 1, $i % 3 + 1).Range.Text = $vals[$i] }
  $s.EndKey(6) | Out-Null; $s.TypeParagraph(); Say 'After the table.'
  $fn = $d.Footnotes.Add($s.Range); $fn.Range.Text = 'Footnote for Salma Ouazzani'
  $d.Sections(1).Headers(1).Range.Text = 'Dossier Odile Marchand'
  $d.Sections(1).Footers(1).Range.Text = 'Pied de page Karim Tazi'
  $box = $d.Shapes.AddTextbox(1, 100, 500, 200, 50); $box.TextFrame.TextRange.Text = 'Box text Hugo Bernard'
  $cm = $d.Comments.Add($d.Paragraphs(1).Range); $cm.Range.Text = 'SECRETCOMMENT'
  $d.TrackRevisions = $true
  $s.EndKey(6) | Out-Null; $s.TypeParagraph(); Say 'Kept line.'
  $f = $d.Content.Find; $rng = $d.Content; if ($rng.Find.Execute('After the table')) { $rng.Delete() | Out-Null }
  $d.TrackRevisions = $false
  $d.SaveAs2([ref]"$Out\word.docx", [ref]16); $d.SaveAs2([ref]"$Out\word.odt", [ref]23); $d.SaveAs2([ref]"$Out\word.rtf", [ref]6); $d.SaveAs2([ref]"$Out\word.doc", [ref]0)
  $d.SaveAs2([ref]"$Out\word.docx", [ref]16); $d.ExportAsFixedFormat("$Out\word.pdf", 17)
  $d.SaveAs2([ref]"$Out\locked.docx", [ref]16, [ref]$false, [ref]"pw"); $d.SaveAs2([ref]"$Out\locked.doc", [ref]0, [ref]$false, [ref]"pw")
  $d.Close([ref]0); $log += 'word ok'
} catch { $log += "word: $_ at $($_.InvocationInfo.ScriptLineNumber)" } finally { if ($w) { $w.Quit([ref]0) } }

try {
  $x = New-Object -ComObject Excel.Application; $x.Visible = $false; $x.DisplayAlerts = $false
  $b = $x.Workbooks.Add(); $sh = $b.Worksheets.Item(1); $sh.Name = 'Staff'
  $h = 'Name','Phone','Birth date','Card','Salary','HiddenCol','Email'
  for ($i = 0; $i -lt 7; $i++) { $sh.Cells.Item(1, $i + 1).Value2 = $h[$i] }
  $sh.Cells.Item(2,1).Value2 = 'Julien Moreau'; $sh.Cells.Item(2,2).Value2 = 661234567; $sh.Cells.Item(2,2).NumberFormat = '0000000000'
  $sh.Cells.Item(2,3).Value2 = 29688; $sh.Cells.Item(2,3).NumberFormat = 'dd/mm/yyyy'
  $sh.Cells.Item(2,4).NumberFormat = '@'; $sh.Cells.Item(2,4).Value2 = '4539148803436467'
  $sh.Cells.Item(2,5).Formula = '=50000+4000'; $sh.Cells.Item(2,6).Value2 = 'SECRETCOL'; $sh.Cells.Item(2,7).Value2 = 'julien.moreau@example.net'
  $sh.Cells.Item(3,1).Value2 = 'SECRETROW'; $sh.Rows.Item(3).Hidden = $true; $sh.Columns.Item(6).Hidden = $true
  $sh.Cells.Item(4,1).Value2 = 'Ana Ruiz'; $sh.Cells.Item(4,7).Value2 = 'ana.ruiz@example.net'
  $sh.Cells.Item(5,1).Value2 = 'SECRETFMT'; $sh.Cells.Item(5,1).NumberFormat = ';;;'
  $sh.Cells.Item(6,1).Value2 = 'SECRETWHITE'; $sh.Cells.Item(6,1).Font.Color = 16777215
  $sh.Cells.Item(7,1).Value2 = 'Shown on blue'; $sh.Cells.Item(7,1).Font.Color = 16777215; $sh.Cells.Item(7,1).Interior.Color = 8388608
  [void]$sh.Cells.Item(2,1).AddComment('SECRETCOMMENT')
  $s2 = $b.Worksheets.Add(); $s2.Name = 'Hid'; $s2.Cells.Item(1,1).Value2 = 'SECRETSHEET'; $s2.Visible = 0
  $s3 = $b.Worksheets.Add(); $s3.Name = 'Notes'; $s3.Cells.Item(2,2).Value2 = 'Call Salma Ouazzani'
  $b.SaveAs("$Out\book.xlsx", 51); $b.SaveAs("$Out\book.ods", 60); $b.SaveAs("$Out\locked.xlsx", 51, 'pw'); $b.Close($false); $log += 'excel ok'
} catch { $log += "excel: $_ at $($_.InvocationInfo.ScriptLineNumber)" } finally { if ($x) { $x.Quit() } }

try {
  $p = New-Object -ComObject PowerPoint.Application
  $k = $p.Presentations.Add(0)
  $a = $k.Slides.Add(1, 12)
  $t1 = $a.Shapes.AddTextbox(1, 50, 50, 400, 50); $t1.TextFrame.TextRange.Text = 'Plan for Julien Moreau'
  $o = $a.Shapes.AddTextbox(1, 5000, 50, 300, 50); $o.TextFrame.TextRange.Text = 'SECRETOFF'
  $v = $a.Shapes.AddTextbox(1, 50, 150, 300, 50); $v.TextFrame.TextRange.Text = 'SECRETSHAPE'; $v.Visible = 0
  $tb = $a.Shapes.AddTable(2, 2, 50, 250, 400, 80).Table; $tb.Cell(1,1).Shape.TextFrame.TextRange.Text = 'Name'; $tb.Cell(1,2).Shape.TextFrame.TextRange.Text = 'Email'; $tb.Cell(2,1).Shape.TextFrame.TextRange.Text = 'Ana Ruiz'; $tb.Cell(2,2).Shape.TextFrame.TextRange.Text = 'ana.ruiz@example.net'
  $a.NotesPage.Shapes.Placeholders(2).TextFrame.TextRange.Text = 'SECRETNOTES'
  $g1 = $a.Shapes.AddTextbox(1, 500, 50, 200, 40); $g1.TextFrame.TextRange.Text = 'Grouped Hugo Bernard'; $g2 = $a.Shapes.AddTextbox(1, 500, 100, 200, 40); $g2.TextFrame.TextRange.Text = 'Grouped two'
  [void]$a.Shapes.Range(@($g1.Name, $g2.Name)).Group()
  $c = $k.Slides.Add(2, 12); $c.Shapes.AddTextbox(1, 50, 50, 300, 50).TextFrame.TextRange.Text = 'SECRETSLIDE'; $c.SlideShowTransition.Hidden = -1
  $e = $k.Slides.Add(3, 12); $e.Shapes.AddTextbox(1, 50, 50, 300, 50).TextFrame.TextRange.Text = 'Last slide'
  $q = $e.Shapes.AddTextbox(1, 50, 200, 400, 50); $q.TextFrame.TextRange.Text = 'Covered SECRETBOX here'
  $blk = $e.Shapes.AddShape(1, 40, 190, 420, 60); $blk.Fill.ForeColor.RGB = 0
  $k.SaveAs("$Out\deck.pptx", 24); $k.SaveAs("$Out\deck.odp", 35); $k.SaveAs("$Out\deck.pdf", 32); $k.Close(); $log += 'ppt ok'
} catch { $log += "ppt: $_ at $($_.InvocationInfo.ScriptLineNumber)" } finally { if ($p -and $p.Presentations.Count -eq 0) { $p.Quit() } }
$log
Get-ChildItem $Out | ForEach-Object { "$($_.Name) $($_.Length)" }


