# 🧁 coco´s recipes

Aplicación móvil para Android (basada en **Rust + Tauri v2**) pensada como recetario y calculadora de costos pastelera, 100% offline y diseñada para uso diario simple y cómodo.

## ✨ Funciones principales

- **Recetario + Calculadora unificada:** cada receta tiene una barra fija arriba con **Costo total**, **Costo c/u** y **Precio sugerido**, con 3 solapas limpias (*Ingredientes*, *Precio*, *Pasos*) y auto-guardado automático.
- **Mis Precios (en cascada):** cargás cuánto pagaste un paquete (ej. *Manteca 200 g = $2.800*) y al actualizar un precio se recalculan automáticamente todas las recetas que lo usan.
- **Sub-recetas / Bases reutilizables:** usá preparaciones base (como *Buttercream* o *Ganache*) dentro de otras recetas con detección de ciclos.
- **Escalado rápido:** `½ tanda`, `1 tanda`, `×2`, `×3` o indicando exactamente cuántas porciones querés preparar.
- **Calculadora de precio de venta:** desglose de ingredientes, cajita/bolsa, `%` de luz/gas/merma, horas de trabajo opcionales, presets (*Ajustado*, *Recomendado*, *Premium*) y copia de presupuesto para WhatsApp.
- **Importar recetas:** pegando texto desde WhatsApp/Instagram/TikTok/Notas (parser offline en Rust que auto-vincula tus precios) o pegando enlaces de blogs de cocina (`JSON-LD`).
- **Modo Cocina:** vista paso a paso gigante, checklist de ingredientes, temporizador con aviso sonoro y pantalla encendida.

## 🛠️ Desarrollo local

```powershell
npm install
npm run dev
```

### Tests del motor en Rust
```powershell
cd src-tauri
cargo test
```

### Compilar APK para Android
```powershell
.\compilar_apk.ps1
```
