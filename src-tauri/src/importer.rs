use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use uuid::Uuid;

use crate::models::{
    AppData, IngredientSource, PantryItem, Recipe, RecipeIngredient, RecipeStep, Unit, UnitFamily,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedIngredientHint {
    pub raw_line: String,
    pub ingredient: RecipeIngredient,
    pub matched_pantry_name: Option<String>,
    pub needs_price: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedRecipePreview {
    pub recipe: Recipe,
    pub ingredients_hints: Vec<ImportedIngredientHint>,
    pub matched_count: usize,
    pub missing_price_count: usize,
    pub source_label: String,
    pub notice: Option<String>,
}

fn normalize_spanish(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            _ => c,
        })
        .collect()
}

fn strip_leading_bullets(line: &str) -> String {
    let trimmed = line.trim();
    let cleaned = trimmed.trim_start_matches(|c: char| {
        if c.is_alphanumeric() || parse_unicode_fraction(c).is_some() {
            return false;
        }
        // Strip leading bullets, dashes, emojis, symbols, and whitespace
        c.is_whitespace()
            || matches!(
                c,
                '-' | '•' | '*' | '▪' | '▫' | '·' | '–' | '—' | '✔' | '✓' | '>' | '»' | '▸' | '▹' | '◦' | '○' | '●' | '✦' | '✧' | '★' | '☆' | '♥' | '♡' | '+' | '~'
            )
            || (!c.is_ascii() && !c.is_alphabetic())
    });
    cleaned.trim().to_string()
}

fn clean_header_candidate(line: &str) -> String {
    let norm = normalize_spanish(line);
    // Keep only alphanumeric, spaces, and ':' to ignore surrounding emojis/stars/lines
    let filtered: String = norm
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == ':' || c.is_whitespace() {
                c
            } else {
                ' '
            }
        })
        .collect();
    filtered
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn match_ingredients_header(line: &str) -> Option<Option<String>> {
    let clean = clean_header_candidate(line);
    let (head, rest) = match clean.split_once(':') {
        Some((h, r)) => (h.trim(), r.trim()),
        None => (clean.trim(), ""),
    };
    let is_match = matches!(
        head,
        "ingredientes"
            | "ingrediente"
            | "que necesitas"
            | "necesitas"
            | "necesitamos"
            | "insumos"
            | "lista de ingredientes"
            | "para la masa"
            | "para el relleno"
            | "para la cobertura"
            | "para decorar"
            | "para el bizcochuelo"
            | "para el glaseado"
            | "para la crema"
            | "para la base"
    ) || (head.starts_with("ingredientes ") && head.len() <= 45)
        || (head.starts_with("para ") && head.len() <= 32 && !head.contains("terminar") && !head.contains("servir"));

    if !is_match {
        return None;
    }

    if !rest.is_empty() {
        // Recover original text after first ':' if there was content on the same line
        if let Some((_, orig_rest)) = line.split_once(':') {
            let trimmed = orig_rest.trim();
            if !trimmed.is_empty() {
                return Some(Some(trimmed.to_string()));
            }
        }
    }
    Some(None)
}

fn match_steps_header(line: &str) -> Option<Option<String>> {
    let clean = clean_header_candidate(line);
    let (head, rest) = match clean.split_once(':') {
        Some((h, r)) => (h.trim(), r.trim()),
        None => (clean.trim(), ""),
    };
    let is_match = matches!(
        head,
        "preparacion"
            | "paso a paso"
            | "pasos"
            | "pasos a seguir"
            | "procedimiento"
            | "elaboracion"
            | "instrucciones"
            | "indicaciones"
            | "como hacerlo"
            | "como hacerla"
            | "como se hace"
            | "como prepararlo"
            | "como prepararla"
            | "como preparar"
            | "modo de preparacion"
            | "modo de elaboracion"
            | "modo de uso"
            | "armado"
            | "coccion"
            | "horneado"
            | "montaje"
            | "desarrollo"
            | "metodo"
            | "manos a la obra"
            | "a cocinar"
            | "receta"
    ) || head.starts_with("preparacion ")
        || head.starts_with("paso a paso ")
        || head.starts_with("procedimiento ")
        || head.starts_with("elaboracion ");

    if !is_match {
        return None;
    }

    if !rest.is_empty() {
        if let Some((_, orig_rest)) = line.split_once(':') {
            let trimmed = orig_rest.trim();
            if !trimmed.is_empty() {
                return Some(Some(trimmed.to_string()));
            }
        }
    }
    Some(None)
}

fn is_noise_line(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return true;
    }
    if trimmed.starts_with('#') {
        return true;
    }
    let has_alnum = trimmed.chars().any(|c| c.is_alphanumeric());
    if !has_alnum {
        return true;
    }
    let norm = normalize_spanish(trimmed);
    norm.starts_with("seguime")
        || norm.starts_with("sigueme")
        || norm.starts_with("guarda esta receta")
        || norm.starts_with("guarda este")
        || norm.starts_with("etiqueta a")
        || norm.starts_with("comparti este")
}

fn strip_step_number(line: &str) -> Option<String> {
    let cleaned = strip_leading_bullets(line);
    let s = cleaned.trim();
    let lower = normalize_spanish(s);
    if let Some(rest) = lower.strip_prefix("paso ") {
        let digit_count = rest.chars().take_while(|c| c.is_ascii_digit()).count();
        if digit_count > 0 {
            let cut = 5 + digit_count;
            let after = s[cut..].trim_start_matches(|c: char| {
                c == ':' || c == '.' || c == ')' || c == '-' || c == '°' || c.is_whitespace()
            });
            if after.chars().count() >= 3 {
                return Some(after.to_string());
            }
        }
    }
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i > 0 && i <= 2 && i < bytes.len() && matches!(bytes[i], b'.' | b')' | b'-' | b':') {
        // Avoid decimals like "1.5 kg"
        if bytes[i] == b'.' && i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit() {
            return None;
        }
        let rest = s[i + 1..].trim();
        if rest.chars().count() >= 3 && !starts_with_qty_and_unit(rest) {
            return Some(rest.to_string());
        }
    }
    None
}

fn starts_with_qty_and_unit(line: &str) -> bool {
    let clean = strip_leading_bullets(line);
    let Some((_, rest)) = parse_leading_quantity(&clean) else {
        return false;
    };
    let Some(first_word) = rest.split_whitespace().next() else {
        return false;
    };
    let norm_fw = normalize_spanish(first_word)
        .trim_matches(|c: char| !c.is_alphanumeric())
        .to_string();
    // Explicitly reject time/temperature words so "30 min en horno" is never an ingredient
    if matches!(
        norm_fw.as_str(),
        "min" | "mins" | "minuto" | "minutos" | "h" | "hs" | "hora" | "horas" | "seg" | "segundos" | "c" | "grados"
    ) {
        return false;
    }
    parse_unit_token(first_word, &rest).is_some()
}

fn looks_like_step_line(line: &str) -> bool {
    let clean = strip_leading_bullets(line);
    if clean.is_empty() {
        return false;
    }
    if strip_step_number(&clean).is_some() {
        return true;
    }
    // If it clearly starts with quantity + culinary unit and is concise, it's an ingredient
    if starts_with_qty_and_unit(&clean) && clean.chars().count() <= 75 {
        return false;
    }

    let norm = normalize_spanish(&clean);

    // Leading action phrases
    const STEP_PREFIXES: &[&str] = &[
        "en un bowl", "en un bol", "en un recipiente", "en una fuente", "en una olla",
        "en una sarten", "en una cacerola", "en una placa", "en una budinera", "en un molde",
        "en el horno", "en otro bowl", "en otro bol", "por otro lado", "por ultimo",
        "luego ", "despues ", "finalmente ", "primero ", "una vez ", "cuando ", "mientras ",
        "antes de ", "al finalizar", "para terminar", "para el armado", "con ayuda de",
        "con una espatula", "con un batidor", "con batidora", "a fuego ", "al horno ",
        "si queres", "si deseas", "tip:", "consejo:", "nota:",
    ];
    if STEP_PREFIXES.iter().any(|p| norm.starts_with(p)) {
        return true;
    }

    // Leading cooking verbs (infinitive, voseo/tuteo imperative, 1st-person plural)
    const STEP_VERBS: &[&str] = &[
        "precalentar", "precalenta", "precalentamos", "batir", "bati", "batimos",
        "mezclar", "mezcla", "mezclamos", "agregar", "agrega", "agregamos",
        "incorporar", "incorpora", "incorporamos", "anadir", "anade", "anadi", "anadimos",
        "sumar", "suma", "sumamos", "unir", "uni", "unimos", "integrar", "integra", "integramos",
        "tamizar", "tamiza", "tamizamos", "derretir", "derreti", "derretimos",
        "hornear", "hornea", "horneamos", "cocinar", "cocina", "cocinamos",
        "llevar", "lleva", "llevamos", "dejar", "deja", "dejamos", "enfriar", "enfria",
        "poner", "pone", "ponemos", "colocar", "coloca", "colocamos",
        "volcar", "volca", "volcamos", "verter", "verte", "vertimos",
        "estirar", "estira", "estiramos", "cortar", "corta", "cortamos",
        "armar", "arma", "armamos", "rellenar", "rellena", "rellenamos",
        "decorar", "decora", "decoramos", "servir", "servi", "servimos",
        "espolvorear", "espolvorea", "cubrir", "cubri", "untar", "unta",
        "enmantecar", "enmanteca", "enharinar", "enharina", "engrasar", "engrasa",
        "forrar", "forra", "reservar", "reserva", "guardar", "guarda",
        "refrigerar", "refrigera", "congelar", "desmoldar", "desmolda",
        "retirar", "retira", "sacar", "saca", "picar", "pica", "rallar", "ralla",
        "procesar", "procesa", "licuar", "licua", "calentar", "calenta",
        "hervir", "hervi", "disolver", "disolve", "amasar", "amasa",
        "formar", "forma", "hacer", "hace", "pintar", "pinta", "pinchar", "pincha",
        "tapar", "tapa", "revolver", "revolve", "remover", "pasar", "pasa",
        "colar", "cola", "separar", "separa", "montar", "monta",
        "arenar", "arena", "blanquear", "cremar", "crema", "hidratar", "hidrata",
        "dividir", "dividi", "aplanar", "enrollar", "escurrir", "pelar", "pela",
        "lavar", "lava", "secar", "seca", "triturar", "tritura", "romper", "rompe",
        "tostar", "tosta", "caramelizar", "glasear", "banar", "bana",
        "distribuir", "distribui", "acomodar", "acomoda", "esparcir", "esparci",
    ];
    let first_word = norm
        .split(|c: char| !c.is_alphanumeric())
        .find(|w| !w.is_empty())
        .unwrap_or("");
    if STEP_VERBS.contains(&first_word) {
        return true;
    }

    // Instruction phrases anywhere in the sentence
    const STEP_CONTAINS: &[&str] = &[
        "hasta que", "hasta lograr", "hasta integrar", "hasta dorar", "hasta obtener",
        "hasta formar", "al horno", "del horno", "horno precalentado", "horno medio",
        "horno moderado", "en la heladera", "en heladera", "a bano maria",
        "de a poco", "de a uno", "sin batir", "movimientos envolventes",
        "forma envolvente", "con un palillo", "el palillo", "escarbadientes",
        "durante ", "por unos ", "a 180", "a 170", "a 160", "a 190", "a 200",
    ];
    if STEP_CONTAINS.iter().any(|p| norm.contains(p)) {
        return true;
    }

    // Temperature or duration line (e.g., "180°C 30 minutos")
    let (mins, temp) = extract_step_meta(&clean);
    if mins.is_some() || temp.is_some() {
        return true;
    }

    // Long prose sentence without leading quantity+unit is almost always a step
    let word_count = norm.split_whitespace().count();
    if word_count >= 9 || clean.chars().count() >= 68 {
        return true;
    }

    false
}

fn parse_unicode_fraction(ch: char) -> Option<f64> {
    match ch {
        '½' => Some(0.5),
        '¼' => Some(0.25),
        '¾' => Some(0.75),
        '⅓' => Some(1.0 / 3.0),
        '⅔' => Some(2.0 / 3.0),
        '⅛' => Some(0.125),
        _ => None,
    }
}

fn parse_number_token(tok: &str) -> Option<f64> {
    let t = tok.trim();
    if t.is_empty() {
        return None;
    }
    if t.chars().count() == 1 {
        if let Some(f) = parse_unicode_fraction(t.chars().next()?) {
            return Some(f);
        }
    }
    // Check mixed unicode fraction like "1½"
    if let Some(last) = t.chars().last() {
        if let Some(frac) = parse_unicode_fraction(last) {
            let prefix: String = t.chars().take(t.chars().count() - 1).collect();
            if let Ok(whole) = prefix.replace(',', ".").parse::<f64>() {
                return Some(whole + frac);
            }
        }
    }
    // Slash fraction like "1/2"
    if let Some((a, b)) = t.split_once('/') {
        let num = a.replace(',', ".").parse::<f64>().ok()?;
        let den = b.replace(',', ".").parse::<f64>().ok()?;
        if den > 0.0 {
            return Some(num / den);
        }
    }
    t.replace(',', ".").parse::<f64>().ok()
}

fn parse_leading_quantity(s: &str) -> Option<(f64, String)> {
    let trimmed = s.trim();
    let lower = normalize_spanish(trimmed);

    // Handle Spanish words at start ("medio", "media", "un", "una")
    for (word, val) in [("medio ", 0.5), ("media ", 0.5), ("una ", 1.0), ("un ", 1.0)] {
        if lower.starts_with(word) {
            let rest = trimmed[word.len()..].trim().to_string();
            return Some((val, rest));
        }
    }

    // Handle attached unit like "200g" or "1,5kg" or "250ml"
    let mut num_end = 0;
    let chars: Vec<(usize, char)> = trimmed.char_indices().collect();
    for &(idx, ch) in &chars {
        if ch.is_ascii_digit() || ch == '.' || ch == ',' || ch == '/' || parse_unicode_fraction(ch).is_some() {
            num_end = idx + ch.len_utf8();
        } else {
            break;
        }
    }
    if num_end == 0 {
        return None;
    }

    let first_tok = &trimmed[..num_end];
    let first_val = parse_number_token(first_tok)?;
    let rest_after_first = trimmed[num_end..].trim_start();

    // Check mixed fraction like "1 1/2" or "1 ½"
    let mut parts = rest_after_first.splitn(2, char::is_whitespace);
    if let Some(second_tok) = parts.next() {
        if (second_tok.contains('/') || second_tok.chars().any(|c| parse_unicode_fraction(c).is_some()))
            && !second_tok.chars().any(|c| c.is_alphabetic())
        {
            if let Some(frac_val) = parse_number_token(second_tok) {
                let remaining = parts.next().unwrap_or("").trim().to_string();
                return Some((first_val + frac_val, remaining));
            }
        }
    }

    Some((first_val, rest_after_first.to_string()))
}

fn parse_unit_token(token: &str, name_hint: &str) -> Option<(Unit, f64, Option<String>)> {
    let norm = normalize_spanish(token).trim_matches(|c: char| !c.is_alphanumeric()).to_string();
    match norm.as_str() {
        "kg" | "kilo" | "kilos" | "kilogramo" | "kilogramos" => Some((Unit::Kilogram, 1.0, None)),
        "g" | "gr" | "grs" | "gramo" | "gramos" => Some((Unit::Gram, 1.0, None)),
        "l" | "lt" | "lts" | "litro" | "litros" => Some((Unit::Liter, 1.0, None)),
        "ml" | "cc" | "mililitro" | "mililitros" => Some((Unit::Milliliter, 1.0, None)),
        "cda" | "cdas" | "cucharada" | "cucharadas" | "tbsp" => Some((Unit::Tablespoon, 1.0, None)),
        "cdta" | "cdtas" | "cdita" | "cditas" | "cucharadita" | "cucharaditas" | "tsp" => {
            Some((Unit::Teaspoon, 1.0, None))
        }
        "pizca" | "pizcas" => Some((Unit::Pinch, 1.0, None)),
        "docena" | "docenas" => Some((Unit::Dozen, 1.0, None)),
        "maple" | "maples" => Some((Unit::Maple30, 1.0, None)),
        "u" | "un" | "ud" | "uds" | "unidad" | "unidades" | "paquete" | "paquetes" | "pote" | "potes"
        | "sobre" | "sobres" => Some((Unit::Unit, 1.0, None)),
        "taza" | "tazas" | "cup" | "cups" => {
            let nh = normalize_spanish(name_hint);
            let is_liquid = nh.contains("leche")
                || nh.contains("agua")
                || nh.contains("crema")
                || nh.contains("aceite")
                || nh.contains("jugo")
                || nh.contains("cafe")
                || nh.contains("miel");
            if is_liquid {
                Some((Unit::Milliliter, 240.0, Some("orig: en tazas".into())))
            } else {
                Some((Unit::Gram, 150.0, Some("orig: en tazas".into())))
            }
        }
        _ => None,
    }
}

fn find_matching_pantry<'a>(name: &str, pantry: &'a [PantryItem]) -> Option<&'a PantryItem> {
    // Descriptive qualifiers that shouldn't prevent matching a saved pantry ingredient
    // (e.g. "aceite neutro" / "aceite de girasol" -> saved "Aceite", "harina leudante" -> "Harina 0000")
    let stop = [
        "de", "del", "la", "el", "los", "las", "para", "con", "sin", "en", "a", "o", "y",
        "pomada", "blanda", "blando", "fria", "frio", "helada", "helado", "tibia", "tibio", "caliente",
        "tamizada", "tamizado", "derretida", "derretido", "fundida", "fundido", "ambiente", "temperatura",
        "picado", "picada", "picados", "picadas", "rallado", "rallada", "ralladura",
        "pelado", "pelada", "pelados", "peladas", "molido", "molida",
        "fresco", "fresca", "frescos", "frescas", "grande", "grandes", "mediano", "mediana", "medianos", "medianas",
        "chico", "chica", "chicos", "chicas", "gusto", "opcional", "cantidad", "necesaria", "cn",
        "blanca", "blanco", "neutro", "neutra", "vegetal", "girasol", "maiz", "comun",
        "refinada", "refinado", "repostero", "repostera", "entera", "entero", "descremada", "descremado",
        "liquida", "liquido", "puro", "pura", "natural", "casero", "casera", "suave",
        "fino", "fina", "grueso", "gruesa", "entrefina", "extra", "virgen", "calidad", "tipo",
        "chorrito", "gotas", "gotitas",
    ];
    let norm_name = normalize_spanish(name);
    let raw_tokens: Vec<&str> = norm_name
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| t.len() >= 2)
        .collect();
    let tokens: Vec<&str> = raw_tokens
        .iter()
        .copied()
        .filter(|t| !stop.contains(t))
        .collect();

    if tokens.is_empty() {
        return None;
    }

    let mut best: Option<(i32, &PantryItem)> = None;
    for item in pantry {
        if item.category == "Packaging" {
            continue;
        }
        let item_norm = normalize_spanish(&item.name);
        let item_raw_tokens: Vec<&str> = item_norm
            .split(|c: char| !c.is_alphanumeric())
            .filter(|t| t.len() >= 2)
            .collect();
        let item_tokens: Vec<&str> = item_raw_tokens
            .iter()
            .copied()
            .filter(|t| !stop.contains(t))
            .collect();

        if item_tokens.is_empty() {
            continue;
        }

        let mut score = 0;
        if norm_name == item_norm {
            score += 120;
        } else if raw_tokens.iter().any(|&rt| rt == item_norm)
            || item_raw_tokens.iter().any(|&irt| irt == norm_name)
        {
            // Whole-word containment (e.g., pantry "aceite" inside "aceite neutro")
            score += 65;
        } else if norm_name.contains(&item_norm) || item_norm.contains(&norm_name) {
            score += 40;
        }

        // Core token overlap (supports short words like "sal" and singular/plural like "huevo"/"huevos")
        let mut matched_item_tokens = 0;
        for it in &item_tokens {
            let it_sing = it.trim_end_matches('s');
            let hit = tokens.iter().any(|t| {
                let t_sing = t.trim_end_matches('s');
                t == it || (t_sing.len() >= 3 && t_sing == it_sing)
            });
            if hit {
                matched_item_tokens += 1;
                score += 30;
            }
        }

        // Bonus for matching raw qualifiers too (e.g. "harina 0000" prefers "Harina 0000" over "Harina integral")
        for rt in &raw_tokens {
            if item_raw_tokens.contains(rt) && stop.contains(rt) {
                score += 8;
            }
        }

        // Bonus when ALL core tokens of the pantry item are present in the recipe ingredient
        if matched_item_tokens == item_tokens.len() && matched_item_tokens > 0 {
            score += 22;
        } else {
            let missing_item_tokens = item_tokens.len().saturating_sub(matched_item_tokens) as i32;
            score -= missing_item_tokens * 14;
        }

        // Guard against false-positive compound ingredients
        if norm_name.contains("impalpable") && item_norm.contains("comun") {
            score -= 80;
        }
        if !norm_name.contains("impalpable") && item_norm.contains("impalpable") {
            score -= 60;
        }
        if norm_name.contains("dulce de leche") && !item_norm.contains("dulce") {
            score -= 90;
        }
        if norm_name.contains("crema de leche") && !item_norm.contains("crema") {
            score -= 90;
        }
        if norm_name.contains("leche condensada") && !item_norm.contains("condensada") {
            score -= 70;
        }
        if norm_name.contains("leche en polvo") && !item_norm.contains("polvo") {
            score -= 70;
        }
        if norm_name.contains("cacao") && !item_norm.contains("cacao") && !item_norm.contains("chocolate") {
            score -= 70;
        }
        if norm_name.contains("polvo de hornear") && !item_norm.contains("hornear") {
            score -= 70;
        }
        if norm_name.contains("mani") && !item_norm.contains("mani") {
            score -= 70;
        }
        if norm_name.contains("chocolate blanco") && item_norm.contains("semiamargo") {
            score -= 30;
        }

        if score >= 30 && matched_item_tokens > 0 {
            if best.map(|(bs, _)| score > bs).unwrap_or(true) {
                best = Some((score, item));
            }
        }
    }

    best.map(|(_, item)| item)
}

fn adapt_qty_unit_for_pantry(
    qty: f64,
    unit: Unit,
    note: &str,
    target_family: UnitFamily,
) -> (f64, Unit, String) {
    let mut final_qty = qty;
    let mut final_unit = unit;
    let mut final_note = note.to_string();

    if unit.family() == target_family {
        return (final_qty, final_unit, final_note);
    }

    let push_note = |buf: &mut String, extra: &str| {
        if !buf.is_empty() {
            buf.push_str(" · ");
        }
        buf.push_str(extra);
    };

    match (unit, target_family) {
        // Spoons / pinch -> Mass (e.g. polvo de hornear, cacao, azúcar, sal)
        (Unit::Tablespoon, UnitFamily::Mass) => {
            push_note(&mut final_note, &format!("{} {}", qty, unit.label()));
            final_qty = qty * 15.0;
            final_unit = Unit::Gram;
        }
        (Unit::Teaspoon, UnitFamily::Mass) => {
            push_note(&mut final_note, &format!("{} {}", qty, unit.label()));
            final_qty = qty * 5.0;
            final_unit = Unit::Gram;
        }
        (Unit::Pinch, UnitFamily::Mass) => {
            push_note(&mut final_note, &format!("{} {}", qty, unit.label()));
            final_qty = qty * 1.0;
            final_unit = Unit::Gram;
        }
        // Mass <-> Volume (1 g ≈ 1 ml for baking liquids/oils like "100 g aceite neutro" -> saved "Aceite" in L/ml)
        (Unit::Gram, UnitFamily::Volume) => {
            push_note(&mut final_note, &format!("orig: {} g", qty));
            final_qty = qty;
            final_unit = Unit::Milliliter;
        }
        (Unit::Kilogram, UnitFamily::Volume) => {
            push_note(&mut final_note, &format!("orig: {} kg", qty));
            final_qty = qty * 1000.0;
            final_unit = Unit::Milliliter;
        }
        (Unit::Milliliter, UnitFamily::Mass) => {
            push_note(&mut final_note, &format!("orig: {} ml", qty));
            final_qty = qty;
            final_unit = Unit::Gram;
        }
        (Unit::Liter, UnitFamily::Mass) => {
            push_note(&mut final_note, &format!("orig: {} L", qty));
            final_qty = qty * 1000.0;
            final_unit = Unit::Gram;
        }
        // Count/unit fallback (e.g. "aceite c/n", "1 chorrito de aceite") -> keep linked to pantry!
        (_, UnitFamily::Mass) => {
            push_note(&mut final_note, "revisar cant.");
            final_unit = Unit::Gram;
            if final_qty <= 1.0 {
                final_qty = 15.0;
            }
        }
        (_, UnitFamily::Volume) => {
            push_note(&mut final_note, "revisar cant.");
            final_unit = Unit::Milliliter;
            if final_qty <= 1.0 {
                final_qty = 15.0;
            }
        }
        (_, UnitFamily::Count) => {
            push_note(&mut final_note, "revisar cant.");
            final_unit = Unit::Unit;
        }
    }

    (final_qty, final_unit, final_note)
}

fn capitalize_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => String::new(),
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

pub fn parse_ingredient_line(raw: &str, data: &AppData) -> ImportedIngredientHint {
    let cleaned = strip_leading_bullets(raw);
    let mut qty = 1.0;
    let mut unit = Unit::Unit;
    let mut note = String::new();
    let mut rest = cleaned.clone();

    if let Some((q, after_q)) = parse_leading_quantity(&cleaned) {
        qty = q;
        rest = after_q;
    }

    // Check if first word of `rest` is a unit
    let mut split = rest.splitn(2, char::is_whitespace);
    if let Some(first_word) = split.next() {
        let after_unit = split.next().unwrap_or("").trim();
        if let Some((parsed_unit, mult, unit_note)) = parse_unit_token(first_word, after_unit) {
            unit = parsed_unit;
            qty *= mult;
            if let Some(un) = unit_note {
                note = un;
            }
            rest = after_unit.to_string();
        }
    }

    // Strip leading "de " / "del "
    let lower_rest = normalize_spanish(&rest);
    if lower_rest.starts_with("de ") {
        rest = rest[3..].trim().to_string();
    } else if lower_rest.starts_with("del ") {
        rest = rest[4..].trim().to_string();
    }

    // Extract parenthetical note like "(a temperatura ambiente)"
    if let (Some(open), Some(close)) = (rest.find('('), rest.find(')')) {
        if close > open {
            let paren = rest[open + 1..close].trim().to_string();
            if !paren.is_empty() {
                if !note.is_empty() {
                    note.push_str(" · ");
                }
                note.push_str(&paren);
            }
            rest = format!("{}{}", rest[..open].trim(), rest[close + 1..].trim()).trim().to_string();
        }
    }

    let name = if rest.is_empty() {
        cleaned.clone()
    } else {
        capitalize_first(rest.trim_matches(|c: char| c == ',' || c == '.' || c == ';'))
    };

    if let Some(matched) = find_matching_pantry(&name, &data.pantry) {
        let (final_qty, final_unit, final_note) =
            adapt_qty_unit_for_pantry(qty, unit, &note, matched.package_unit.family());

        return ImportedIngredientHint {
            raw_line: cleaned,
            ingredient: RecipeIngredient {
                id: Uuid::new_v4().to_string(),
                source: IngredientSource::Pantry {
                    item_id: matched.id.clone(),
                },
                quantity: final_qty,
                unit: final_unit,
                note: final_note,
            },
            matched_pantry_name: Some(matched.name.clone()),
            needs_price: matched.package_price <= 0.0,
        };
    }

    // Default custom package size matching the ingredient's unit family
    let (pkg_size, pkg_unit) = match unit.family() {
        UnitFamily::Mass => (1.0, Unit::Kilogram),
        UnitFamily::Volume => (1.0, Unit::Liter),
        UnitFamily::Count => (1.0, Unit::Unit),
    };

    ImportedIngredientHint {
        raw_line: cleaned,
        ingredient: RecipeIngredient {
            id: Uuid::new_v4().to_string(),
            source: IngredientSource::Custom {
                name,
                package_size: pkg_size,
                package_unit: pkg_unit,
                package_price: 0.0,
            },
            quantity: qty,
            unit,
            note,
        },
        matched_pantry_name: None,
        needs_price: true,
    }
}

fn extract_step_meta(text: &str) -> (Option<u32>, Option<u16>) {
    let norm = normalize_spanish(text);
    let mut temp: Option<u16> = None;
    let mut mins: Option<u32> = None;

    let tokens: Vec<&str> = norm.split_whitespace().collect();
    for i in 0..tokens.len() {
        let tok = tokens[i];
        // Temperature: "180°c", "180°", "180 grados"
        if tok.contains('°') || tok.ends_with("°c") {
            let digits: String = tok.chars().take_while(|c| c.is_ascii_digit()).collect();
            if let Ok(t) = digits.parse::<u16>() {
                if (80..=280).contains(&t) {
                    temp = Some(t);
                }
            }
        } else if let Ok(n) = tok.trim_matches(|c: char| !c.is_ascii_digit()).parse::<u32>() {
            if let Some(&next) = tokens.get(i + 1) {
                let next_clean = next.trim_matches(|c: char| !c.is_alphabetic());
                if matches!(next_clean, "grados" | "c") && (80..=280).contains(&n) {
                    temp = Some(n as u16);
                } else if matches!(next_clean, "min" | "mins" | "minuto" | "minutos") && (1..=600).contains(&n) {
                    mins = Some(n);
                } else if matches!(next_clean, "hora" | "horas" | "hs" | "h") && (1..=12).contains(&n) {
                    mins = Some(n * 60);
                }
            }
        }
    }
    (mins, temp)
}

fn extract_yield(text: &str) -> Option<(f64, Unit, String)> {
    let norm = normalize_spanish(text);
    for keyword in ["rinde ", "salen ", "para ", "rendimiento: ", "rendimiento "] {
        if let Some(pos) = norm.find(keyword) {
            let after = &norm[pos + keyword.len()..];
            let mut parts = after.split_whitespace();
            if let Some(num_tok) = parts.next() {
                if let Ok(amount) = num_tok.replace(',', ".").parse::<f64>() {
                    if amount > 0.0 && amount < 10000.0 {
                        let word = parts
                            .next()
                            .unwrap_or("porciones")
                            .trim_matches(|c: char| !c.is_alphanumeric());
                        let unit = match word {
                            "g" | "gr" | "grs" | "gramos" => Unit::Gram,
                            "kg" | "kilo" | "kilos" => Unit::Kilogram,
                            "ml" | "cc" => Unit::Milliliter,
                            "l" | "litro" | "litros" => Unit::Liter,
                            _ => Unit::Unit,
                        };
                        let label = if word.is_empty() {
                            "porciones".to_string()
                        } else {
                            word.to_string()
                        };
                        return Some((amount, unit, label));
                    }
                }
            }
        }
    }
    None
}

fn looks_like_ingredient_line(line: &str) -> bool {
    let clean = strip_leading_bullets(line);
    if clean.is_empty() || clean.chars().count() > 95 {
        return false;
    }
    if strip_step_number(&clean).is_some() {
        return false;
    }
    if looks_like_step_line(&clean) {
        return false;
    }
    if starts_with_qty_and_unit(&clean) {
        return true;
    }
    // Quantity without unit (e.g. "3 huevos", "1 limón") — make sure it's not time/temperature
    if let Some((_, rest)) = parse_leading_quantity(&clean) {
        let first_word = normalize_spanish(rest.split_whitespace().next().unwrap_or(""))
            .trim_matches(|c: char| !c.is_alphanumeric())
            .to_string();
        if matches!(
            first_word.as_str(),
            "min" | "mins" | "minuto" | "minutos" | "h" | "hs" | "hora" | "horas" | "grados" | "c"
        ) || rest.starts_with('°')
        {
            return false;
        }
        return !rest.is_empty() && clean.split_whitespace().count() <= 8;
    }
    false
}

pub fn parse_recipe_text(raw: &str, data: &AppData) -> Result<ImportedRecipePreview, String> {
    let lines: Vec<String> = raw
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !is_noise_line(l))
        .collect();

    if lines.is_empty() {
        return Err("Pegá el texto de una receta para poder leerla.".into());
    }

    let mut title = String::new();
    let mut yield_info = extract_yield(raw);
    let mut raw_ingredients: Vec<String> = Vec::new();
    let mut raw_steps: Vec<String> = Vec::new();

    #[derive(PartialEq)]
    enum Mode {
        Auto,
        Ingredients,
        Steps,
    }
    let mut mode = Mode::Auto;

    for (idx, line) in lines.iter().enumerate() {
        if let Some(inline_rest) = match_ingredients_header(line) {
            mode = Mode::Ingredients;
            if let Some(rest_text) = inline_rest {
                if !looks_like_step_line(&rest_text) {
                    raw_ingredients.push(rest_text);
                }
            }
            continue;
        }
        if let Some(inline_rest) = match_steps_header(line) {
            mode = Mode::Steps;
            if let Some(rest_text) = inline_rest {
                let step_clean = strip_step_number(&rest_text)
                    .unwrap_or_else(|| strip_leading_bullets(&rest_text));
                if !step_clean.is_empty() {
                    raw_steps.push(step_clean);
                }
            }
            continue;
        }

        let norm = normalize_spanish(line);

        // First line that isn't a quantity, step, or yield is usually the title
        if idx == 0
            && title.is_empty()
            && !looks_like_ingredient_line(line)
            && !looks_like_step_line(line)
            && strip_step_number(line).is_none()
        {
            let clean_title = strip_leading_bullets(line);
            if clean_title.chars().count() <= 90 {
                title = clean_title;
                continue;
            }
        }

        // Skip pure yield metadata line
        if yield_info.is_none() {
            if let Some(y) = extract_yield(line) {
                yield_info = Some(y);
                if line.chars().count() < 45 {
                    continue;
                }
            }
        } else if (norm.starts_with("rinde")
            || norm.starts_with("rendimiento")
            || norm.starts_with("porciones")
            || norm.starts_with("salen"))
            && line.chars().count() < 45
        {
            continue;
        }

        match mode {
            Mode::Ingredients => {
                if let Some(step_text) = strip_step_number(line) {
                    mode = Mode::Steps;
                    raw_steps.push(step_text);
                } else if looks_like_step_line(line) && !starts_with_qty_and_unit(line) {
                    mode = Mode::Steps;
                    let text = strip_leading_bullets(line);
                    if !text.is_empty() {
                        raw_steps.push(text);
                    }
                } else {
                    raw_ingredients.push(line.clone());
                }
            }
            Mode::Steps => {
                let text = strip_step_number(line).unwrap_or_else(|| strip_leading_bullets(line));
                if !text.is_empty() {
                    raw_steps.push(text);
                }
            }
            Mode::Auto => {
                if let Some(step_text) = strip_step_number(line) {
                    if !raw_ingredients.is_empty() {
                        mode = Mode::Steps;
                    }
                    raw_steps.push(step_text);
                } else if looks_like_step_line(line) && !starts_with_qty_and_unit(line) {
                    if !raw_ingredients.is_empty() {
                        mode = Mode::Steps;
                    }
                    let text = strip_leading_bullets(line);
                    if !text.is_empty() {
                        raw_steps.push(text);
                    }
                } else if looks_like_ingredient_line(line) {
                    raw_ingredients.push(line.clone());
                } else if line.chars().count() >= 38 || !raw_steps.is_empty() {
                    let text = strip_leading_bullets(line);
                    if !text.is_empty() {
                        raw_steps.push(text);
                    }
                } else if title.is_empty() {
                    title = strip_leading_bullets(line);
                } else {
                    raw_ingredients.push(line.clone());
                }
            }
        }
    }

    if raw_ingredients.is_empty() && raw_steps.is_empty() {
        return Err("No pudimos detectar ingredientes ni pasos en ese texto.".into());
    }

    if title.is_empty() {
        title = "Receta importada".into();
    }

    let (yield_amount, yield_unit, yield_label) =
        yield_info.unwrap_or((12.0, Unit::Unit, "porciones".into()));

    let hints: Vec<ImportedIngredientHint> = raw_ingredients
        .iter()
        .map(|l| parse_ingredient_line(l, data))
        .collect();

    let matched_count = hints.iter().filter(|h| h.matched_pantry_name.is_some()).count();
    let missing_price_count = hints.iter().filter(|h| h.needs_price).count();

    let ingredients = hints.iter().map(|h| h.ingredient.clone()).collect();
    let steps: Vec<RecipeStep> = raw_steps
        .into_iter()
        .map(|text| {
            let (minutes, temperature_c) = extract_step_meta(&text);
            RecipeStep {
                id: Uuid::new_v4().to_string(),
                text,
                minutes,
                temperature_c,
            }
        })
        .collect();

    let recipe = Recipe {
        id: String::new(),
        name: title,
        category: "Dulces".into(),
        is_sub_recipe: false,
        favorite: false,
        photo_data_url: None,
        yield_amount,
        yield_unit,
        yield_label,
        ingredients,
        packaging: vec![],
        steps,
        overhead_percent: data.settings.default_overhead_percent,
        labor_minutes: 30.0,
        use_labor: false,
        pricing_mode: data.settings.default_pricing_mode,
        pricing_value: data.settings.default_pricing_value,
        notes: String::new(),
        created_at: String::new(),
        updated_at: String::new(),
    };

    Ok(ImportedRecipePreview {
        recipe,
        ingredients_hints: hints,
        matched_count,
        missing_price_count,
        source_label: "Texto pegado".into(),
        notice: None,
    })
}

fn find_recipe_json_ld(val: &Value) -> Option<&Value> {
    match val {
        Value::Array(arr) => arr.iter().find_map(find_recipe_json_ld),
        Value::Object(map) => {
            if let Some(t) = map.get("@type") {
                let is_recipe = match t {
                    Value::String(s) => s.eq_ignore_ascii_case("Recipe"),
                    Value::Array(arr) => arr
                        .iter()
                        .any(|x| x.as_str().map(|s| s.eq_ignore_ascii_case("Recipe")).unwrap_or(false)),
                    _ => false,
                };
                if is_recipe {
                    return Some(val);
                }
            }
            if let Some(graph) = map.get("@graph") {
                if let Some(found) = find_recipe_json_ld(graph) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn extract_json_ld_blocks(html: &str) -> Vec<String> {
    let mut blocks = Vec::new();
    let lower = html.to_lowercase();
    let mut search_from = 0;

    while let Some(rel_start) = lower[search_from..].find("<script") {
        let tag_start = search_from + rel_start;
        let Some(tag_end_rel) = lower[tag_start..].find('>') else {
            break;
        };
        let tag_end = tag_start + tag_end_rel;
        let open_tag = &lower[tag_start..=tag_end];
        let Some(close_rel) = lower[tag_end + 1..].find("</script>") else {
            break;
        };
        let close_start = tag_end + 1 + close_rel;

        if open_tag.contains("ld+json") {
            let content = html[tag_end + 1..close_start].trim();
            if !content.is_empty() {
                blocks.push(content.to_string());
            }
        }
        search_from = close_start + 9;
    }
    blocks
}

fn decode_basic_entities(s: &str) -> String {
    s.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&deg;", "°")
        .replace("&frac12;", "½")
        .replace("&frac14;", "¼")
        .replace("&frac34;", "¾")
        .trim()
        .to_string()
}

fn extract_instructions_from_ld(val: &Value, out: &mut Vec<String>) {
    match val {
        Value::String(s) => {
            for line in s.lines() {
                let clean = decode_basic_entities(line);
                if !clean.is_empty() {
                    out.push(clean);
                }
            }
        }
        Value::Array(arr) => {
            for item in arr {
                extract_instructions_from_ld(item, out);
            }
        }
        Value::Object(map) => {
            if let Some(text) = map.get("text").and_then(|v| v.as_str()) {
                let clean = decode_basic_entities(text);
                if !clean.is_empty() {
                    out.push(clean);
                }
            } else if let Some(items) = map.get("itemListElement") {
                extract_instructions_from_ld(items, out);
            }
        }
        _ => {}
    }
}

fn extract_image_from_ld(val: &Value) -> Option<String> {
    match val {
        Value::String(s) if s.starts_with("http") => Some(s.clone()),
        Value::Array(arr) => arr.iter().find_map(extract_image_from_ld),
        Value::Object(map) => map.get("url").and_then(|v| v.as_str()).map(|s| s.to_string()),
        _ => None,
    }
}

pub fn import_recipe_from_url(url: &str, data: &AppData) -> Result<ImportedRecipePreview, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("Pegá un enlace que empiece con https://...".into());
    }

    let lower_url = trimmed.to_lowercase();
    if lower_url.contains("instagram.com")
        || lower_url.contains("tiktok.com")
        || lower_url.contains("facebook.com")
        || lower_url.contains("fb.watch")
        || lower_url.contains("youtu.be")
        || lower_url.contains("youtube.com")
    {
        return Err(
            "Instagram, TikTok y YouTube no dejan leer enlaces directos. Copiá el texto de la descripción y pegalo en la pestaña 'Pegar texto': ¡la leemos en 1 segundo!"
                .into(),
        );
    }

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(8))
        .timeout_read(Duration::from_secs(12))
        .build();

    let resp = agent
        .get(trimmed)
        .set(
            "User-Agent",
            "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
        )
        .set("Accept-Language", "es-AR,es;q=0.9,en;q=0.8")
        .call()
        .map_err(|_| "No pudimos abrir esa página (revisá tu conexión o probá copiando y pegando el texto).".to_string())?;

    let html = resp
        .into_string()
        .map_err(|_| "No se pudo leer el contenido de la página.".to_string())?;

    parse_recipe_from_html(&html, trimmed, data)
}

pub fn parse_recipe_from_html(
    html: &str,
    url: &str,
    data: &AppData,
) -> Result<ImportedRecipePreview, String> {
    let blocks = extract_json_ld_blocks(html);
    for block in blocks {
        let Ok(parsed) = serde_json::from_str::<Value>(&block) else {
            continue;
        };
        let Some(recipe_ld) = find_recipe_json_ld(&parsed) else {
            continue;
        };

        let name = recipe_ld
            .get("name")
            .and_then(|v| v.as_str())
            .map(decode_basic_entities)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Receta importada".into());

        let raw_ing_list: Vec<String> = recipe_ld
            .get("recipeIngredient")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|x| x.as_str().map(decode_basic_entities))
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();

        let mut raw_steps = Vec::new();
        if let Some(inst) = recipe_ld.get("recipeInstructions") {
            extract_instructions_from_ld(inst, &mut raw_steps);
        }

        let yield_raw = recipe_ld.get("recipeYield").and_then(|v| match v {
            Value::String(s) => Some(s.clone()),
            Value::Number(n) => Some(n.to_string()),
            Value::Array(arr) => arr.first().and_then(|x| x.as_str().map(|s| s.to_string())),
            _ => None,
        });
        let (yield_amount, yield_unit, yield_label) = yield_raw
            .as_deref()
            .and_then(|y| extract_yield(&format!("rinde {y}")))
            .unwrap_or((12.0, Unit::Unit, "porciones".into()));

        let photo = recipe_ld.get("image").and_then(extract_image_from_ld);

        let hints: Vec<ImportedIngredientHint> = raw_ing_list
            .iter()
            .map(|l| parse_ingredient_line(l, data))
            .collect();
        let matched_count = hints.iter().filter(|h| h.matched_pantry_name.is_some()).count();
        let missing_price_count = hints.iter().filter(|h| h.needs_price).count();

        let steps: Vec<RecipeStep> = raw_steps
            .into_iter()
            .map(|text| {
                let (minutes, temperature_c) = extract_step_meta(&text);
                RecipeStep {
                    id: Uuid::new_v4().to_string(),
                    text,
                    minutes,
                    temperature_c,
                }
            })
            .collect();

        let recipe = Recipe {
            id: String::new(),
            name,
            category: "Dulces".into(),
            is_sub_recipe: false,
            favorite: false,
            photo_data_url: photo,
            yield_amount,
            yield_unit,
            yield_label,
            ingredients: hints.iter().map(|h| h.ingredient.clone()).collect(),
            packaging: vec![],
            steps,
            overhead_percent: data.settings.default_overhead_percent,
            labor_minutes: 30.0,
            use_labor: false,
            pricing_mode: data.settings.default_pricing_mode,
            pricing_value: data.settings.default_pricing_value,
            notes: format!("Importada de {url}"),
            created_at: String::new(),
            updated_at: String::new(),
        };

        return Ok(ImportedRecipePreview {
            recipe,
            ingredients_hints: hints,
            matched_count,
            missing_price_count,
            source_label: "Enlace web".into(),
            notice: None,
        });
    }

    Err("Esa página no trae la receta en formato automático. Copiá el texto de la receta y pegalo en 'Pegar texto'.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::default_seed_data;

    #[test]
    fn parses_whatsapp_spanish_recipe_and_matches_pantry() {
        let data = default_seed_data();
        let sample = r#"
        Budín de Vainilla Casero
        Rinde 10 porciones

        Ingredientes:
        - 200 gr de manteca pomada
        - 1/2 kg de harina 0000
        - 3 huevos
        - 1 cdita de esencia de vainilla
        - 100 g de nueces picadas

        Preparación:
        1. Batir la manteca con el azúcar durante 5 minutos.
        2. Hornear a 180°C durante 35 minutos.
        "#;

        let preview = parse_recipe_text(sample, &data).unwrap();
        assert_eq!(preview.recipe.name, "Budín de Vainilla Casero");
        assert_eq!(preview.recipe.yield_amount, 10.0);
        assert_eq!(preview.recipe.ingredients.len(), 5);
        assert_eq!(preview.matched_count, 4); // manteca, harina, huevos, vainilla
        assert_eq!(preview.missing_price_count, 1); // nueces
        assert_eq!(preview.recipe.steps.len(), 2);
        assert_eq!(preview.recipe.steps[0].minutes, Some(5));
        assert_eq!(preview.recipe.steps[1].temperature_c, Some(180));
        assert_eq!(preview.recipe.steps[1].minutes, Some(35));
    }

    #[test]
    fn parses_json_ld_recipe_from_html() {
        let data = default_seed_data();
        let html = r#"
        <html><head>
        <script type="application/ld+json">
        {
          "@context": "https://schema.org",
          "@type": "Recipe",
          "name": "Brownies Clásicos",
          "recipeYield": "16 cuadrados",
          "recipeIngredient": [
            "200 g de chocolate cobertura semiamargo",
            "150 g de manteca",
            "3 huevos"
          ],
          "recipeInstructions": [
            {"@type": "HowToStep", "text": "Derretir el chocolate con la manteca."},
            {"@type": "HowToStep", "text": "Hornear a 170 grados por 25 minutos."}
          ]
        }
        </script>
        </head><body></body></html>
        "#;

        let preview = parse_recipe_from_html(html, "https://ejemplo.com/brownies", &data).unwrap();
        assert_eq!(preview.recipe.name, "Brownies Clásicos");
        assert_eq!(preview.recipe.yield_amount, 16.0);
        assert_eq!(preview.recipe.ingredients.len(), 3);
        assert_eq!(preview.matched_count, 3);
        assert_eq!(preview.recipe.steps.len(), 2);
        assert_eq!(preview.recipe.steps[1].temperature_c, Some(170));
        assert_eq!(preview.recipe.steps[1].minutes, Some(25));
    }

    #[test]
    fn rejects_instagram_link_with_helpful_tip() {
        let data = default_seed_data();
        let err = import_recipe_from_url("https://www.instagram.com/reel/abc123/", &data).unwrap_err();
        assert!(err.contains("Pegar texto"));
    }

    #[test]
    fn reuses_existing_pantry_aceite_for_aceite_neutro_across_units() {
        let mut data = default_seed_data();
        data.pantry.push(PantryItem {
            id: "p-aceite".into(),
            name: "Aceite".into(),
            category: "Lácteos".into(),
            package_size: 900.0,
            package_unit: Unit::Milliliter,
            package_price: 2500.0,
            notes: "".into(),
            updated_at: "2026-01-01".into(),
        });

        let sample = r#"
        Budín de Naranja
        Ingredientes:
        - 100 ml de aceite neutro
        - 80 g de aceite neutro
        - 2 cdas de aceite de girasol
        - 200 g de harina 0000
        - 3 huevos
        "#;

        let preview = parse_recipe_text(sample, &data).unwrap();
        assert_eq!(preview.recipe.ingredients.len(), 5);
        assert_eq!(preview.matched_count, 5);
        assert_eq!(preview.missing_price_count, 0);
        for i in 0..3 {
            assert_eq!(preview.ingredients_hints[i].matched_pantry_name.as_deref(), Some("Aceite"));
            assert_eq!(preview.recipe.ingredients[i].unit.family(), UnitFamily::Volume);
        }
    }

    #[test]
    fn never_counts_unnumbered_or_emoji_header_steps_as_ingredients() {
        let data = default_seed_data();
        let sample = r#"
        Torta de Chocolate Fácil
        ✨ Ingredientes:
        - 200 g de harina 0000
        - 150 g de azúcar común
        - 3 huevos
        🥣 Preparación:
        Precalentar el horno a 180°C y enmantecar el molde.
        Batir los huevos con el azúcar hasta que quede espumoso.
        Incorporar la harina tamizada con movimientos envolventes.
        Hornear durante 35 minutos.
        Dejar enfriar antes de desmoldar.
        #pasteleria #recetas
        "#;

        let preview = parse_recipe_text(sample, &data).unwrap();
        assert_eq!(preview.recipe.ingredients.len(), 3);
        assert_eq!(preview.recipe.steps.len(), 5);
        assert_eq!(preview.recipe.steps[0].temperature_c, Some(180));
        assert_eq!(preview.recipe.steps[3].minutes, Some(35));
    }

    #[test]
    fn switches_from_ingredients_to_steps_even_without_steps_header() {
        let data = default_seed_data();
        let sample = r#"
        Galletitas Express
        Ingredientes:
        200 g de harina 0000
        100 g de manteca
        100 g de azúcar común

        Mezclar la manteca con el azúcar.
        Agregar la harina y unir la masa sin amasar.
        Estirar, cortar y llevar a horno 180°C por 12 minutos.
        "#;

        let preview = parse_recipe_text(sample, &data).unwrap();
        assert_eq!(preview.recipe.ingredients.len(), 3);
        assert_eq!(preview.recipe.steps.len(), 3);
    }
}
