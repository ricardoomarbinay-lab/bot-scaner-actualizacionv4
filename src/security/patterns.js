// Patrones del antihack, antispam y anti-dox, portados del bot de referencia.

/* ----------------------------- ANTI-ESTAFA ----------------------------- */

export const LINK = /https?:\/\/\S+|discord\.gg\/\S+|(?:^|\s)www\.\S+/i;

export const HACKEO =
  /\b(?:hackead[oa]s?|hackearon|hackeo|hackeada|hacked|me\s+hackearon|cuenta\s+hackeada)\b/i;

export const ESTAFA = new RegExp(
  [
    String.raw`(?:free|gratis)\s*nitro|nitro\s*(?:gratis|free|gift)|discord\.gift|discord\s*nitro\s*(?:for|gratis)`,
    String.raw`steam\s*gift|steam\s*(?:gratis|free)|(?:skins?|inventario)\s+(?:gratis|free)`,
    String.raw`airdrop|claim\s+(?:your|ur)\s+(?:gift|reward|prize|bonus)|reclam[aá]\s+tu\s+(?:regalo|premio|bono)`,
    String.raw`mr\.?\s*beast|beast\s*games|elon\s*musk\s*(?:giveaway|sorteo)`,
    String.raw`giveaway|sorteo\s+(?:de\s+)?\$?\d|you(?:'|’)?ve\s+been\s+selected|fuiste\s+seleccionad[oa]`,
    String.raw`promo\s*code|c[oó]digo\s+promo(?:cional)?|promocode|free\s+credits|cr[eé]ditos\s+gratis`,
    String.raw`(?:join|entr[aá]|unite)\s+(?:this|este|a)\s+casino|casino\s+(?:bonus|bono)|crypto\s*casino`,
    String.raw`(?:withdraw(?:al)?|retir[aá])\s+(?:success|exitoso)|wallet\s*address|connect\s+(?:your\s+)?wallet|conect[aá]\s+tu\s+(?:wallet|billetera)`,
    String.raw`(?:i|me)\s+(?:accidentally|por\s+error)\s+reported|te\s+report[eé]\s+por\s+error|your\s+account\s+(?:will\s+be|has\s+been)\s+(?:banned|suspended|disabled)`,
    String.raw`unusual\s+account\s+activity|actividad\s+inusual|verify\s+your\s+(?:account|discord)|verific[aá]\s+tu\s+cuenta|security\s+check`,
    String.raw`(?:scan|escane[aá])\s+(?:the|este|el)?\s*(?:qr|c[oó]digo\s+qr)|qr\s*code\s*(?:to|para)\s*(?:verify|login|claim|verificar)`,
    String.raw`try\s+my\s+game|prob[aá]\s+mi\s+juego|play\s+my\s+game|test\s+my\s+game`,
    String.raw`discord\s*(?:staff|support|moderator)\s+(?:here|team)|soporte\s+de\s+discord|partner\s*program\s*(?:application|invite)`,
    String.raw`double\s+your\s+(?:crypto|btc|eth|usdt|money)|duplic[aá]\s+tu\s+(?:dinero|cripto)|investment\s+opportunity|inversi[oó]n\s+garantizada`,
  ].join("|"),
  "i"
);

export const DOMINIO_PHISHING =
  /(?:dlscord|discorcl|discrod|disc0rd|discord-?(?:nitro|gift|app-?gift|airdrop|promo)|steamcommunnity|steamcomminuty|steamcommunlty|steancommunity|grabify|iplogger|blasze|2no\.co|leancoding|yip\.su)/i;

export const ACORTADOR =
  /\b(?:bit\.ly|tinyurl\.com|cutt\.ly|is\.gd|rb\.gy|t\.ly|shorturl\.at|goo\.su)\//i;

export const ARCHIVO_PELIGROSO =
  /\.(?:exe|scr|bat|cmd|msi|jar|vbs|ps1|com|pif|lnk|apk|hta|cpl|reg|dll)$/i;

// OCR de capturas
const OCR_FUERTE = new RegExp(
  [
    String.raw`withdraw(?:al)?\s*success`,
    String.raw`withdrawal\s*amount`,
    String.raw`select\s+a\s+withdraw`,
    String.raw`wallet\s*address`,
    String.raw`promo\s*code`,
    String.raw`activate\s*code`,
    String.raw`vip[\s-]*club`,
    String.raw`(?:trc|erc|bep)\s*-?\s*20`,
    String.raw`beast\s*games`,
    String.raw`mr\.?\s*beast`,
    String.raw`free\s*nitro`,
    String.raw`steam\s*gift`,
    String.raw`airdrop`,
    String.raw`claim\s+(?:your\s+)?(?:reward|prize|bonus)`,
    String.raw`connect\s+(?:your\s+)?wallet`,
    String.raw`you(?:'|’)?ve\s+been\s+selected`,
  ].join("|"),
  "i"
);

const OCR_DEBIL = [
  /casino/i,
  /bonus/i,
  /deposit/i,
  /withdraw/i,
  /usdt|tether/i,
  /bitcoin|\bbtc\b|\beth\b|crypto/i,
  /jackpot/i,
  /giveaway/i,
  /\bvip\b/i,
  /\bnetwork\b/i,
  /balance/i,
  /\bcoins?\b/i,
  /\bnitro\b/i,
];

export function motivoDeTexto(texto, hayLink, hayImagen) {
  if (!texto) return null;
  if (DOMINIO_PHISHING.test(texto)) return "link de phishing o de robo de IP";
  if (ESTAFA.test(texto) && (hayLink || hayImagen)) {
    return "mensaje de estafa (regalos, casino, cripto, nitro gratis, verificación falsa...)";
  }
  if (HACKEO.test(texto) && (hayLink || hayImagen)) {
    return "link o imagen que habla de hackeo";
  }
  if (
    ACORTADOR.test(texto) &&
    /giveaway|reward|claim|free|gratis|regalo|premio|nitro|casino|bonus|bono/i.test(texto)
  ) {
    return "link acortado con gancho de estafa";
  }
  return null;
}

export function motivoDeOcr(texto) {
  if (!texto || texto.length < 8) return null;
  const t = texto.replace(/\s+/g, " ");
  const fuerte = t.match(OCR_FUERTE);
  if (fuerte) return `captura de estafa ("${fuerte[0].trim().slice(0, 40)}")`;
  const debiles = OCR_DEBIL.filter((r) => r.test(t)).length;
  if (debiles >= 3) return "captura de casino o retiro de cripto";
  return null;
}

/* -------------------------------- ANTI-DOX ------------------------------- */

const NOMBRE_COMPLETO =
  /\b(?:nombre\s+completo|nombre\s+y\s+apellido)\b\s*[:\-]?\s*[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}){1,3}/;

const NOMBRE_ETIQUETADO =
  /\bnombre\b\s*[:\-]\s*[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}){1,3}/;

const DNI_ETIQUETADO =
  /\b(?:dni|d\.n\.i\.?|documento(?:\s+nacional)?)\b\s*[:#-]?\s*(\d{1,2}\.?\d{3}\.?\d{3}|\d{7,8})/i;

const DNI_PUNTEADO = /\b\d{2}\.\d{3}\.\d{3}\b/;

const CUIT_ETIQUETADO =
  /\b(?:cuil|cuit)\b\s*[:#-]?\s*(\d{2}[-\s.]?\d{8}[-\s.]?\d|\d{11})/i;

const CUIT_BARE = /\b(?:20|23|24|27|30|33|34)[-\s.]?\d{8}[-\s.]?\d\b/;

const TELEFONO =
  /(?:\+?54\s?9?\s?\d{2,4}[-\s]?\d{4}[-\s]?\d{4}|\b(?:telefono|tel[eé]fono|tel|cel|celular|whatsapp|wsp)\b\s*[:#-]?\s*\+?\d[\d\s-]{6,})/i;

const DIRECCION =
  /\b(?:direcci[oó]n|domicilio|vive\s+en|reside\s+en)\b[^\n]{0,100}\d{1,5}/i;

const DIRECCION_ESTRUCTURA =
  /\b(?:calle|avenida|av\.?|pasaje|ruta)\s+[A-ZÁÉÍÓÚÑa-záéíóúñ0-9.\s]{2,40}?\s+\d{1,5}\b/i;

const AMENAZA_DOX =
  /\b(?:te\s+voy\s+a\s+doxear|vas\s+a\s+ser\s+doxead[oa]|tengo\s+(?:tu|sus)\s+(?:dni|direcci[oó]n|domicilio|datos)|voy\s+a\s+filtrar\s+(?:tu|su)\s+(?:dni|direcci[oó]n|domicilio|datos)|filtro\s+(?:tu|su)\s+(?:dni|direcci[oó]n|domicilio))\b/i;

/**
 * Devuelve { tipo, evidencia } si el texto parece dox, o null.
 * Diseñado para no banear por decir solo "nombre" o "DNI" sin datos.
 */
export function detectDox(rawText) {
  const texto = String(rawText ?? "").replace(/\u200b/g, "");
  if (!texto || texto.length < 4) return null;

  const ev = (tipo, match) => ({ tipo, evidencia: String(match).slice(0, 180) });

  const amenaza = texto.match(AMENAZA_DOX);
  if (amenaza) return ev("amenaza de dox", amenaza[0]);

  const cuit = texto.match(CUIT_ETIQUETADO) ?? texto.match(CUIT_BARE);
  if (cuit) return ev("CUIL/CUIT", cuit[0]);

  const dni = texto.match(DNI_ETIQUETADO) ?? texto.match(DNI_PUNTEADO);
  if (dni) return ev("DNI", dni[0]);

  const tel = texto.match(TELEFONO);
  if (tel) return ev("teléfono", tel[0]);

  const dir = texto.match(DIRECCION) ?? texto.match(DIRECCION_ESTRUCTURA);
  if (dir) return ev("dirección", dir[0]);

  const nombreCompleto = texto.match(NOMBRE_COMPLETO);
  if (nombreCompleto) return ev("nombre completo", nombreCompleto[0]);

  // "nombre: Juan Pérez" solo cuenta si hay otro dato fuerte en el mensaje.
  const nombreEtiquetado = texto.match(NOMBRE_ETIQUETADO);
  const otroDato =
    DNI_PUNTEADO.test(texto) ||
    CUIT_BARE.test(texto) ||
    TELEFONO.test(texto) ||
    DIRECCION.test(texto) ||
    /\b(?:dni|documento|cuil|cuit)\b\s*[:#-]?\s*\d/i.test(texto);
  if (nombreEtiquetado && otroDato) return ev("nombre + otro dato", nombreEtiquetado[0]);

  // Nombre y apellido + número de documento sin etiquetas.
  const nombre = texto.match(
    /\b[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,}\b/
  );
  const numero = texto.match(/\b\d{7,8}\b|\b\d{2}\.\d{3}\.\d{3}\b/);
  if (nombre && numero) {
    return ev("nombre + documento", `${nombre[0]} / ${numero[0]}`);
  }

  return null;
}
