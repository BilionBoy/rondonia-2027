"""Gera o painel de Educação a partir da planilha do SDE, usando apenas Python."""

import argparse
from base64 import b64encode
import json
import posixpath
import re
import unicodedata
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DEFAULT_BOOK = ROOT.parent / "estado-ro 2" / ROOT.name / "Educacao_RO_Final.xlsx"


def normalize(value):
    ascii_text = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z0-9]", "", ascii_text.upper())


def number(value):
    return int(float(value)) if value else 0


def fields(row, columns):
    return [row.get(column, "") for column in columns.split()]


def read_book(path):
    with ZipFile(path) as book:
        shared = []
        if "xl/sharedStrings.xml" in book.namelist():
            shared = [
                "".join(item.itertext())
                for item in ET.fromstring(book.read("xl/sharedStrings.xml"))
            ]
        targets = {
            item.get("Id"): item.get("Target")
            for item in ET.fromstring(book.read("xl/_rels/workbook.xml.rels"))
        }
        sheets = {}
        for sheet in ET.fromstring(book.read("xl/workbook.xml")).findall(".//{*}sheet"):
            rel = next(value for key, value in sheet.attrib.items() if key.endswith("}id"))
            target = targets[rel]
            entry = target.lstrip("/") if target.startswith("/") else posixpath.join("xl", target)
            rows = {}
            with book.open(entry) as stream:
                for _, node in ET.iterparse(stream, events=("end",)):
                    if not node.tag.endswith("}row"):
                        continue
                    row = {}
                    for cell in node:
                        value = cell.findtext("{*}v", "")
                        kind = cell.get("t")
                        if kind == "inlineStr":
                            value = "".join(t.text or "" for t in cell.findall(".//{*}t"))
                        elif kind == "s":
                            value = shared[int(value)]
                        if value:
                            row[cell.get("r").rstrip("0123456789")] = value.strip()
                    if row:
                        rows[int(node.get("r"))] = row
                    node.clear()
            sheets[sheet.get("name")] = rows
    return sheets


def geography():
    directory = ROOT / "dados-fonte" / "ibge"
    names = {
        str(item["id"]): item["nome"]
        for item in json.loads((directory / "ro-municipios-nomes.json").read_text())
    }
    geo = json.loads((directory / "ro-municipios.geojson").read_text())
    lookup = {normalize(name): code for code, name in names.items()}
    for code, name in names.items():
        if "D'Oeste" in name:
            lookup[normalize(name.replace("D'Oeste", "do Oeste"))] = code
    localities = {
        "Porto Velho": [
            "Vista Alegre do Abunã", "União Bandeirantes", "Extrema", "de Rio Pardo",
            "Nova Califórnia", "Jacy Paraná", "de Calama", "Nazaré", "São Carlos",
        ],
        "Nova Mamoré": ["de Jacinópolis"],
        "Ji-Paraná": ["Nova Londrina"],
        "Guajará-Mirim": ["Surpresa"],
    }
    for city, districts in localities.items():
        for district in districts:
            lookup[normalize(f"Distrito {district}")] = lookup[normalize(city)]
    maps = []
    for feature in geo["features"]:
        code = str(feature["properties"]["codarea"])
        shape = feature["geometry"]
        polygons = [shape["coordinates"]] if shape["type"] == "Polygon" else shape["coordinates"]
        paths = [[[round(x, 4), round(y, 4)] for x, y in ring]
                 for polygon in polygons for ring in polygon]
        maps.append([code, names[code], paths, [len(polygon) for polygon in polygons]])
    return lookup, sorted(maps, key=lambda item: normalize(item[1]))


def select(sheet, column, pattern):
    return (row for row in sheet.values() if re.fullmatch(pattern, row.get(column, "")))


def collect(path):
    sheets = read_book(path)
    lookup, maps = geography()
    school_rows = select(sheets["Escolas"], "B", r"\d{8}")
    schools = {}
    for row in school_rows:
        inep, name, cre, place, status = fields(row, "B C D E F")
        zone, address, modes = fields(row, "N O P")
        schools[inep] = dict(
            id=inep, name=name, cre=cre, place=place, city=lookup.get(normalize(place), ""),
            active=status == "Ativa", counts=list(map(number, fields(row, "G H I J K L M"))),
            zone=zone, address=address, modes=modes,
        )

    classes = []
    for row in select(sheets["Turmas"], "B", r"202[56]"):
        year, code, inep, name, kind, grade, mode, label = fields(row, "B C D E F G H I")
        cre, place, shift, extension = fields(row, "M N O P")
        schools.setdefault(inep, dict(
            id=inep, name=name, cre=cre, place=place, city=lookup.get(normalize(place), ""),
            active=None, counts=None, zone="", address="", modes="",
        ))
        classes.append([
            int(year), inep, code, kind == "Principal", grade, mode, label,
            *map(number, fields(row, "J K L")), shift, extension,
        ])

    staff = sheets["Professores"]
    staffing = {
        name: [[row["F"], number(row["G"])] for index, row in staff.items()
               if start <= index <= end and row.get("F") and row.get("G", "").isdigit()]
        for name, start, end in [("funções", 13, 47), ("ambientes", 49, 76),
                                 ("disciplinas", 145, max(staff))]
    }
    staffing["escolas"] = [
        [row["B"], row.get("C", ""), number(row.get("D", ""))]
        for row in select(staff, "B", r"\d{8}")
    ]
    staffing["resumo"] = list(map(number, fields(staff[8], "B C D E F")))
    history_sheet = sheets["Histórico anual"]
    history = [
        list(map(number, fields(row, "B C D E F G H I J K L M N O P")))
        for row in select(history_sheet, "B", r"20(?:1[3-9]|2[0-6])")
    ]
    calendars = [
        fields(row, "B C D E F G H I J K L M N O P Q")
        for row in select(history_sheet, "B", r"\d{8}")
    ]
    special = sheets["Educação especial"]
    special_years = [list(map(number, fields(special[index], "B C D E"))) for index in (30, 31)]
    special_schools = [
        [int(row["B"]), row["C"], row["D"], number(row.get("E")), number(row.get("F"))]
        for index, row in special.items()
        if index >= 36 and row.get("B") in ("2025", "2026") and row.get("C", "").isdigit()
    ]
    audit = sheets["Auditoria"]
    audit_rows = [
        fields(row, "B C D E F") for row in audit.values()
        if re.fullmatch(r"-?\d+(?:\.\d+)?", row.get("E", ""))
    ]
    pending = [
        fields(row, "B C D E F G H I")
        for row in audit.values()
        if row.get("D") in ("2025", "2026") and re.fullmatch(r"\d{8}", row.get("C", ""))
    ]
    dropout = sheets["Evasão escolar"][8]
    school_counts = list(schools.values())
    return dict(
        source=path.name, date=dropout["F"], schools=school_counts, classes=classes,
        map=maps, staff=staffing, history=history, calendars=calendars,
        specialYears=special_years, specialSchools=special_schools, audit=audit_rows,
        pending=pending, dropout=[int(dropout["B"]), number(dropout["D"])],
        special=number(sheets["Painel"][8]["G"]),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("planilha", nargs="?", type=Path, default=DEFAULT_BOOK)
    parser.add_argument("--saida", type=Path)
    parser.add_argument("--publicar", action="store_true", help="Gera a página pública com contatos institucionais.")
    args = parser.parse_args()
    output = args.saida or ROOT / ("site" if args.publicar else "esbocos") / "educacao.html"
    data = collect(args.planilha)
    public = args.publicar or (ROOT / "site") in output.resolve().parents
    data["public"] = public
    if public:
        for school in data["schools"]:
            registration = school["zone"]
            zone = re.match(r"^(?:URBANA|RURAL)\b", registration, flags=re.IGNORECASE)
            emails = re.findall(r"[\w.+-]+@(?:[\w-]+\.)*ro\.gov\.br\b(?![\w.-])", registration, flags=re.IGNORECASE)
            school["zone"] = " · ".join(dict.fromkeys([zone.group() if zone else "", *emails])).strip(" ·")
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    html = (HERE / "painel.html").read_text()
    inter = b64encode((ROOT / "vendor" / "fontes" / "inter-var.woff2").read_bytes()).decode()
    css = (HERE / "painel.css").read_text().replace("__FONT_INTER__", inter)
    for marker, content in [
        ("/*__ESTILO__*/", css),
        ("/*__THREE__*/", (ROOT / "vendor" / "three.min.js").read_text().replace("</script", "<\\/script")),
        ("/*__MAPA3D__*/", (HERE / "mapa3d.js").read_text()),
        ("/*__APP__*/", (HERE / "painel.js").read_text()),
        ("__DADOS_JSON__", payload),
    ]:
        html = html.replace(marker, content, 1)
    output.write_text(html, encoding="utf-8")
    print(f"{output}: {len(data['classes']):,} turmas, "
          f"{sum(school['active'] is not None for school in data['schools'])} escolas cadastradas")


if __name__ == "__main__":
    main()
