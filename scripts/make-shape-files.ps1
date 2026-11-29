param([string]$Out)
$ErrorActionPreference = 'Stop'
if (Get-Process WINWORD -ErrorAction SilentlyContinue) { 'Word is open: not touching it'; exit 2 }
New-Item -ItemType Directory -Force $Out | Out-Null
$w = New-Object -ComObject Word.Application; $w.Visible = $false; $w.DisplayAlerts = 0
function NewDoc {
  $d = $w.Documents.Add(); $s = $w.Selection
  $lines = 'First paragraph, clearly visible to everybody.','Second paragraph, also visible.','The salary of SECRETONE is in this line.','Between the two, visible or left out.','Much further down the page there is a visible line A.','Visible line B.','Visible line C.','Visible line D.','Visible line E.','Visible line F.','Visible line G.','Last visible line Z.'
  foreach ($l in $lines) { $s.TypeText($l); $s.TypeParagraph() }
  return $d
}
function SaveAll($d, $name) {
  $d.SaveAs2([ref]"$Out\$name.docx", [ref]16); $d.SaveAs2([ref]"$Out\$name.odt", [ref]23); $d.SaveAs2([ref]"$Out\$name.rtf", [ref]6); $d.SaveAs2([ref]"$Out\$name.doc", [ref]0)
  $d.SaveAs2([ref]"$Out\$name.docx", [ref]16); $d.ExportAsFixedFormat("$Out\$name.pdf", 17); $d.Close([ref]0)
}
function Place($sh, $rel, $top) { $sh.WrapFormat.Type = 3; $sh.RelativeHorizontalPosition = 0; $sh.Left = 0; $sh.RelativeVerticalPosition = $rel; $sh.Top = [single]$top }
try {
  # 1 a black box on the paragraph it hangs from; 2 hanging from another paragraph, above; 3 fixed on the page
  # 4 behind the text (hides nothing); 5 beside the text; 6 no fill; 7 a filled text box over the line; 8 a picture-like group
  $d = NewDoc; $sh = $d.Shapes.AddShape(1, 0, 0, 400, 20, [ref]$d.Paragraphs(3).Range); $sh.Fill.ForeColor.RGB = 0; Place $sh 2 0; SaveAll $d 'shape-on'
  $d = NewDoc; $sh = $d.Shapes.AddShape(1, 0, 0, 400, 24, [ref]$d.Paragraphs(1).Range); $sh.Fill.ForeColor.RGB = 16777215; $sh.Line.Visible = 0; $y = [single]$d.Paragraphs(3).Range.Information(6) - [single]$d.Paragraphs(1).Range.Information(6); Place $sh 2 $y; SaveAll $d 'shape-below'
  $d = NewDoc; $sh = $d.Shapes.AddShape(1, 0, 0, 400, 24, [ref]$d.Paragraphs(6).Range); $sh.Fill.ForeColor.RGB = 0; $y = [single]$d.Paragraphs(3).Range.Information(6) - [single]$d.Paragraphs(6).Range.Information(6); Place $sh 2 $y; SaveAll $d 'shape-above'
  $d = NewDoc; $sh = $d.Shapes.AddShape(1, 0, 0, 400, 24, [ref]$d.Paragraphs(1).Range); $sh.Fill.ForeColor.RGB = 0; Place $sh 1 ([single]$d.Paragraphs(3).Range.Information(6)); SaveAll $d 'shape-fixed'
  $d = NewDoc; $sh = $d.Shapes.AddShape(1, 0, 0, 400, 20, [ref]$d.Paragraphs(3).Range); $sh.Fill.ForeColor.RGB = 13434828; Place $sh 2 0; $sh.WrapFormat.Type = 5; SaveAll $d 'shape-behind'
  $d = NewDoc; $sh = $d.Shapes.AddShape(1, 0, 0, 60, 30, [ref]$d.Paragraphs(3).Range); $sh.Fill.ForeColor.RGB = 0; Place $sh 2 0; $sh.WrapFormat.Type = 0; SaveAll $d 'shape-beside'
  $d = NewDoc; $sh = $d.Shapes.AddShape(1, 0, 0, 400, 20, [ref]$d.Paragraphs(3).Range); $sh.Fill.Visible = 0; Place $sh 2 0; SaveAll $d 'shape-empty'
  $d = NewDoc; $sh = $d.Shapes.AddTextbox(1, 0, 0, 400, 26, [ref]$d.Paragraphs(3).Range); $sh.TextFrame.TextRange.Text = 'REDACTED'; $sh.Fill.ForeColor.RGB = 16777215; Place $sh 2 (-3); SaveAll $d 'shape-label'
  # in the margin: hides nothing
  $d = NewDoc; $sh = $d.Shapes.AddShape(1, 0, 0, 400, 30, [ref]$d.Paragraphs(1).Range); $sh.Fill.ForeColor.RGB = 0; Place $sh 1 10; SaveAll $d 'shape-margin'
  'ok'
} catch { "error: $_ at $($_.InvocationInfo.ScriptLineNumber)" } finally { $w.Quit([ref]0) }
(Get-ChildItem $Out -Filter 'shape-*').Count
