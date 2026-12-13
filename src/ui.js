// Conversión centralizada a Components V2 (EmbedV2).
// Permite reutilizar los EmbedBuilder existentes y mostrarlos como tarjetas V2.
import {
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from "discord.js";

const MAX_TEXTO = 3800;

function recortar(texto, max = MAX_TEXTO) {
  const s = String(texto ?? "");
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function bloquesDeCampos(fields = []) {
  const bloques = [];
  let actual = "";

  for (const f of fields) {
    const linea = `**${recortar(f.name, 200)}**\n${recortar(f.value, 1000)}`;
    if ((actual ? actual.length + 2 : 0) + linea.length > MAX_TEXTO) {
      if (actual) bloques.push(actual);
      actual = linea;
    } else {
      actual = actual ? `${actual}\n\n${linea}` : linea;
    }
  }
  if (actual) bloques.push(actual);
  return bloques;
}

/**
 * Convierte un EmbedBuilder/Embed (y opcionalmente content + action rows)
 * en un mensaje Components V2.
 */
export function v2FromEmbed(
  embed,
  {
    content = undefined,
    components = [],
    ephemeral = false,
    allowedMentions = { parse: [] },
  } = {}
) {
  const data = embed?.data ?? embed ?? {};
  const container = new ContainerBuilder();

  const partes = [];
  if (content) partes.push(String(content));
  if (data.author?.name) partes.push(`-# ${data.author.name}`);
  if (data.title) partes.push(`## ${data.title}`);
  if (data.description) partes.push(String(data.description));

  const thumb = data.thumbnail?.url;

  if (partes.length) {
    const texto = recortar(partes.join("\n"));
    if (thumb) {
      container.addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(texto)
          )
          .setThumbnailAccessory(
            new ThumbnailBuilder().setURL(thumb)
          )
      );
    } else {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(texto)
      );
    }
  }

  const fields = data.fields ?? [];
  if (fields.length) {
    container.addSeparatorComponents(new SeparatorBuilder());
    for (const bloque of bloquesDeCampos(fields)) {
      container.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(bloque)
      );
    }
  }

  if (data.footer?.text) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# ${recortar(data.footer.text, 1000)}`)
    );
  }

  for (const row of components.filter(Boolean)) {
    container.addActionRowComponents(row);
  }

  let flags = MessageFlags.IsComponentsV2;
  if (ephemeral) flags |= MessageFlags.Ephemeral;

  return {
    components: [container],
    flags,
    allowedMentions,
  };
}

export function v2DesdeTexto(texto, { ephemeral = false } = {}) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(String(texto ?? "").slice(0, 4000))
    );

  let flags = MessageFlags.IsComponentsV2;
  if (ephemeral) flags |= MessageFlags.Ephemeral;

  return { components: [container], flags };
}

/** Busca un customId en componentes V2 anidados (contenedores, secciones, filas). */
export function tieneCustomId(message, customId) {
  const buscar = (componentes) => {
    for (const c of componentes ?? []) {
      if (c?.customId === customId) return true;
      if (c?.components && buscar(c.components)) return true;
    }
    return false;
  };
  return buscar(message?.components);
}
