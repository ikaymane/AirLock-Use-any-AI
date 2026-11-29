# Writes public/samples: three small invented files with something hidden in each, to try Airlock on.
#   python scripts/make-samples.py      (needs reportlab, python-docx, openpyxl; dev only)
# Nobody in them exists, and no author, company or date is left in their properties.
import datetime, io, os, re, zipfile
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
import docx
from docx.shared import Pt, RGBColor
import openpyxl
from openpyxl.styles import Font

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'samples')
os.makedirs(OUT, exist_ok=True)
EPOCH = datetime.datetime(2000, 1, 1)


def contract():
    path = os.path.join(OUT, 'contract-black-box.pdf')
    c = canvas.Canvas(path, pagesize=A4, invariant=1)
    w, h = A4
    c.setFont('Helvetica-Bold', 20)
    c.drawString(72, h - 96, 'Service agreement')
    c.setFont('Helvetica', 12)
    y = h - 140
    for line in [
        'Between Atelier Norddal, 14 rue des Tilleuls, 35000 Rennes, and the client below.',
        'Client: Salma Ouazzani, phone +212 661 23 45 67, salma.ouazzani@example.org',
        'Payment to IBAN MA64 0115 1900 0001 2050 0053 4921 within 30 days.',
    ]:
        c.drawString(72, y, line)
        y -= 24
    # a name under a black box: gone for the eye, still there for a computer
    c.drawString(72, y, 'Guarantor:')
    c.drawString(140, y, 'Odile Marchandeau, passport 19AB48213')
    c.setFillGray(0)
    c.rect(136, y - 5, 260, 18, stroke=0, fill=1)
    y -= 40
    c.drawString(72, y, 'The work starts on 1 March and ends on 30 June. Both parties keep one copy.')
    y -= 24
    # white on white
    c.setFillGray(1)
    c.drawString(72, y, 'Internal note: the client already owes 12 400 EUR to another supplier.')
    c.save()
    raw = open(path, 'rb').read()
    for key in (b'Author', b'Creator', b'Producer', b'Subject', b'Keywords'):
        raw = re.sub(rb'/' + key + rb' \(((?:\\.|[^()\\])*)\)', lambda m: b'/' + key + b' (' + b' ' * len(m.group(1)) + b')', raw)
    open(path, 'wb').write(raw)


def blank(props):
    for k in ('author', 'last_modified_by', 'comments', 'title', 'subject', 'keywords', 'category'):
        setattr(props, k, '')
    props.created = props.modified = EPOCH


def letter():
    d = docx.Document()
    d.add_heading('Letter to a patient', 1)
    d.add_paragraph('Dear Naima Berrada,')
    d.add_paragraph('Your appointment is on 12 March at 10:30. Please bring your card AB123456 and call 06 12 45 78 90 if you cannot come.')
    p = d.add_paragraph('We look forward to seeing you. ')
    r = p.add_run('Do not tell the patient yet: the second test was positive.')
    r.font.hidden = True
    p = d.add_paragraph()
    r = p.add_run('White text: file copied to Dr Teskel Aumard on 2 March.')
    r.font.color.rgb = RGBColor(255, 255, 255)
    r.font.size = Pt(11)
    d.add_paragraph('The reception desk')
    blank(d.core_properties)
    d.core_properties.revision = 1
    d.save(os.path.join(OUT, 'letter-hidden-text.docx'))


def staff():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'Staff'
    ws.append(['Name', 'Email', 'Badge', 'Salary', 'Start'])
    for row in [
        ('Julien Moreau', 'julien.moreau@example.org', 'E-48213', 41200, '2021-03-01'),
        ('Nisrine Tounsi', 'nisrine.tounsi@example.org', 'E-48377', 38900, '2022-09-12'),
        ('Emily Carter', 'emily.carter@example.org', 'E-49002', 52600, '2019-01-07'),
        ('Yskra Olbemar', 'yskra.olbemar@example.org', 'E-49158', 47300, '2023-05-22'),
    ]:
        ws.append(row)
    for c in ws[1]:
        c.font = Font(bold=True)
    ws.column_dimensions['D'].hidden = True
    for col, w in zip('ABCE', (20, 30, 12, 14)):
        ws.column_dimensions[col].width = w
    secret = wb.create_sheet('Layoffs')
    secret.append(['Emily Carter', 'end of June'])
    secret.sheet_state = 'hidden'
    for k in ('creator', 'lastModifiedBy', 'title', 'description', 'subject', 'keywords'):
        setattr(wb.properties, k, None)
    wb.properties.created = wb.properties.modified = EPOCH
    wb.save(os.path.join(OUT, 'staff-hidden-column.xlsx'))


def settle(name):
    """Same bytes at every run: fixed dates in the zip, no application name, no thumbnail of anything."""
    path = os.path.join(OUT, name)
    src = zipfile.ZipFile(path)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as out:
        for n in src.namelist():
            data = src.read(n)
            if n == 'docProps/app.xml':
                data = re.sub(rb'<(Application|Company|Template|Manager)>[^<]*</\1>', b'', data)
            if n == 'docProps/core.xml':
                data = re.sub(rb'(<dcterms:(?:created|modified)[^>]*>)[^<]*', rb'\g<1>2000-01-01T00:00:00Z', data)
            out.writestr(zipfile.ZipInfo(n, (2000, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)
    src.close()
    open(path, 'wb').write(buf.getvalue())


contract()
letter()
staff()
settle('letter-hidden-text.docx')
settle('staff-hidden-column.xlsx')
print(sorted((f, os.path.getsize(os.path.join(OUT, f))) for f in os.listdir(OUT)))
