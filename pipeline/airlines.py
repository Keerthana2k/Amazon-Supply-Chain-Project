"""All-cargo airlines in the live feed: radio callsign prefix, name, and code in the DOT data.

A blank code means that the airline's cargo is reported under its parent, or that we have not matched it.
"""
CARGO = {
    "FDX": ("FedEx", "FX"), "UPS": ("UPS", "5X"), "GTI": ("Atlas Air", "5Y"), "CKS": ("Kalitta Air", "KAQ"),
    "PAC": ("Polar Air Cargo", "PO"), "ABX": ("ABX Air", "ABX"), "ATN": ("Air Transport International", "8C"),
    "CJT": ("Cargojet", "W8"), "BOX": ("AeroLogic", "3S"), "GEC": ("Lufthansa Cargo", ""), "CLX": ("Cargolux", "CV"),
    "NCR": ("National Airlines", "N8"), "BCS": ("DHL (EAT Leipzig)", "QY"), "DHK": ("DHL Air UK", ""),
    "DHX": ("DHL International", ""), "CAO": ("Air China Cargo", ""), "AZG": ("Silk Way West", "7L"),
    "NCA": ("Nippon Cargo", "KZ"), "CSS": ("SF Airlines", ""), "TAY": ("ASL Airlines Belgium", ""),
    "TMN": ("Tasman Cargo", ""), "AIH": ("AirZeta", "KJ"), "CHG": ("Challenge Airlines", "X7"),
    "NAC": ("Northern Air Cargo", "NC")}
CALLSIGN = {code: call for call, (_, code) in CARGO.items() if code}
OTHERS = {"CZ": "China Southern", "OZ": "Asiana", "QR": "Qatar Airways", "AI": "Air India", "AD": "Azul",
          "DHQ": "DHL Aero Expreso", "C8": "Cargolux Italia", "TK": "Turkish Airlines", "EK": "Emirates", "SQ": "Singapore Airlines",
          "CI": "China Airlines", "AC": "Air Canada", "M7": "MasAir"}


def name(code):
    return CARGO[CALLSIGN[code]][0] if code in CALLSIGN else OTHERS.get(code, code)
