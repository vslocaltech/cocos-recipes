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
        matches!(
            c,
            '-' | '•' | '*' | '▪' | '▫' | '·' | '–' | '—' | '✔' | '✓' | '✅' | '👉' | '🧁' | '🍰' | '🍪' | '🥄' | '🥣' | '✦' | '♥'
        ) || c.is_whitespace()
    });
    cleaned.trim().to_string()
}

fn strip_step_number(line: &str) -> Option<String> {
    let s = line.trim();
    let lower = normalize_spanish(s);
    if let Some(rest) = lower.strip_prefix("paso ") {
        let digit_count = rest.chars().take_while(|c| c.is_ascii_digit()).count();
        if digit_count > 0 {
            let cut = 5 + digit_count;
            let after = s[cut..].trim_start_matches(|c: char| c == ':' || c == '.' || c == ')' || c == '-' || c.is_whitespace());
            if !after.is_empty() {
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
        let rest = s[i + 1..].trim();
        if rest.len() > 8 {
            return Some(rest.to_string());
        }
    }
    None
}

fn is_ingredients_header(norm: &str) -> bool {
    let clean = norm.trim_end_matches(':').trim();
    matches!(
        clean,
        "ingredientes"
            | "ingrediente"
            | "que necesitas"
            | "necesitas"
            | "necesitamos"
            | "insumos"
            | "para la masa"
            | "para el relleno"
            | "para la cobertura"
            | "para decorar"
    ) || clean.starts_with("ingredientes ")
        || clean.starts_with("ingredientes:")
}

fn is_steps_header(norm: &str) -> bool {
    let clean = norm.trim_end_matches(':').trim();
    matches!(
        clean,
        "preparacion"
            | "paso a paso"
            | "pasos"
            | "procedimiento"
            | "elaboracion"
            | "instrucciones"
            | "como hacerlo"
            | "como se hace"
            | "modo de preparacion"
            | "receta"
    ) || clean.starts_with("preparacion:")
        || clean.starts_with("paso a paso:")
        || clean.starts_with("procedimiento:")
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
    let stop = [
        "de", "del", "la", "el", "los", "las", "para", "con", "sin", "en", "a", "o", "y",
        "pomada", "fria", "frio", "tamizada", "tamizado", "derretida", "derretido", "ambiente",
        "temperatura", "picado", "picada", "rallado", "rallada", "ralladura", "fresco", "fresca",
        "frescos", "frescas", "grande", "grandes", "mediano", "medianos", "chico", "chicos",
        "gusto", "opcional", "cantidad", "necesaria", "blanca", "blanco",
    ];
    let norm_name = normalize_spanish(name);
    let tokens: Vec<&str> = norm_name
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| t.len() >= 2 && !stop.contains(t))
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
        let item_tokens: Vec<&str> = item_norm
            .split(|c: char| !c.is_alphanumeric())
            .filter(|t| t.len() >= 2 && !stop.contains(t))
            .collect();

        let mut score = 0;
        if norm_name == item_norm {
            score += 100;
        } else if norm_name.contains(&item_norm) || item_norm.contains(&norm_name) {
            score += 55;
        }

        // Singular/plural overlap (huevo vs huevos, harina vs harina 0000)
        let mut matched_tokens = 0;
        for t in &tokens {
            let t_sing = t.trim_end_matches('s');
            for it in &item_tokens {
                let it_sing = it.trim_end_matches('s');
                if t == it || (t_sing.len() >= 4 && t_sing == it_sing) {
                    matched_tokens += 1;
                    score += 25;
                }
            }
        }

        // Distinguish azúcar impalpable vs azúcar común
        if norm_name.contains("impalpable") && item_norm.contains("comun") {
            score -= 60;
        }
        if !norm_name.contains("impalpable") && item_norm.contains("impalpable") {
            score -= 40;
        }
        if norm_name.contains("dulce de leche") && !item_norm.contains("dulce") {
            score -= 40;
        }

        if score >= 25 && matched_tokens > 0 {
            if best.map(|(bs, _)| score > bs).unwrap_or(true) {
                best = Some((score, item));
            }
        }
    }

    best.map(|(_, item)| item)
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
        // Handle dry spoons (cda/cdta) matched to mass pantry items (e.g. polvo de hornear, cacao, azúcar)
        let mut final_qty = qty;
        let mut final_unit = unit;
        let mut final_note = note.clone();

        if matched.package_unit.family() == UnitFamily::Mass
            && matches!(unit, Unit::Tablespoon | Unit::Teaspoon)
        {
            let grams_per_spoon = if unit == Unit::Tablespoon { 15.0 } else { 5.0 };
            if !final_note.is_empty() {
                final_note.push_str(" · ");
            }
            final_note.push_str(&format!("{} {}", qty, unit.label()));
            final_qty = qty * grams_per_spoon;
            final_unit = Unit::Gram;
        }

        if final_unit.family() == matched.package_unit.family() {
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
    if clean.is_empty() || clean.len() > 110 {
        return false;
    }
    if strip_step_number(&clean).is_some() {
        return false;
    }
    parse_leading_quantity(&clean).is_some()
}

pub fn parse_recipe_text(raw: &str, data: &AppData) -> Result<ImportedRecipePreview, String> {
    let lines: Vec<String> = raw
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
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
        let norm = normalize_spanish(line);
        if is_ingredients_header(&norm) {
            mode = Mode::Ingredients;
            continue;
        }
        if is_steps_header(&norm) {
            mode = Mode::Steps;
            continue;
        }

        // First line that isn't a quantity or yield is usually the title
        if idx == 0 && title.is_empty() && !looks_like_ingredient_line(line) && strip_step_number(line).is_none() {
            let clean_title = strip_leading_bullets(line);
            if clean_title.len() <= 90 {
                title = clean_title;
                continue;
            }
        }

        // Skip pure yield metadata line
        if yield_info.is_none() {
            if let Some(y) = extract_yield(line) {
                yield_info = Some(y);
                if line.len() < 45 {
                    continue;
                }
            }
        } else if (norm.starts_with("rinde") || norm.starts_with("rendimiento") || norm.starts_with("porciones"))
            && line.len() < 45
        {
            continue;
        }

        match mode {
            Mode::Ingredients => {
                if let Some(step_text) = strip_step_number(line) {
                    mode = Mode::Steps;
                    raw_steps.push(step_text);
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
                    raw_steps.push(step_text);
                } else if looks_like_ingredient_line(line) {
                    raw_ingredients.push(line.clone());
                } else if line.len() >= 35 {
                    raw_steps.push(strip_leading_bullets(line));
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
}
