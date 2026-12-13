// Sistema de sugerencias con votación estilo poll:
// - Botones ✅ / ❌ con contador, parecidos al poll nativo.
// - Un voto por usuario y NO se puede cambiar.
// - Los votantes se guardan en el estado del bot.
// - /votos (solo OWNER_ID) muestra quién votó a favor y en contra.
import crypto from "node:crypto";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
} from "discord.js";
import { config } from "./config.js";
import { guildState, saveState } from "./store.js";
import { silenciarBorrados } from "./logs.js";
import { LINK, detectDox, motivoDeTexto } from "./security/patterns.js";
import { v2FromEmbed } from "./ui.js";

const COLOR = 0x3498db;
const MAX_FILES = 3;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

const pad = (n) => String(n ?? 0).padStart(4, "0");
const urlMensaje = (guildId, s) =>
  s.channelId && s.messageId
    ? `https://discord.com/channels/${guildId}/${s.channelId}/${s.messageId}`
    : null;

function tabla(guildId) {
  const g = guildState(guildId);
  g.suggestions ??= {};
  g.suggestionCounter ??= 0;
  g.suggestionStats ??= { created: 0 };
  g.suggestionStats.created ??= 0;
  return g;
}

export async function canalSugerencias(guild) {
  const g = guildState(guild.id);
  const id = g.suggestionChannelId || process.env.SUGGESTION_CHANNEL_ID;

  if (id) {
    const ch =
      guild.channels.cache.get(id) ??
      (await guild.channels.fetch(id).catch(() => null));
    if (ch?.isTextBased()) return ch;
  }

  const ch = guild.channels.cache.find(
    (c) =>
      c.isTextBased() &&
      (c.name.includes("ꜱᴜɢᴇʀᴇɴᴄɪᴀꜱ") || c.name.includes("sugerencias"))
  );
  if (ch) {
    g.suggestionChannelId = ch.id;
    saveState();
    return ch;
  }
  return null;
}

async function prepararAdjuntos(adjuntos) {
  const files = [];
  const links = [];
  let total = 0;
  let imageFile = null;
  let imageUrl = null;

  for (const [i, a] of adjuntos.entries()) {
    const name =
      `${i}-${(a.name ?? "archivo").replace(/[^\w.-]/g, "_")}`.slice(-90);
    if (
      i >= MAX_FILES ||
      !a.size ||
      a.size > MAX_FILE_BYTES ||
      total + a.size > MAX_TOTAL_BYTES
    ) {
      links.push(a.url);
      if (!imageUrl && a.contentType?.startsWith("image/")) imageUrl = a.url;
      continue;
    }
    try {
      const res = await fetch(a.url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      total += buf.length;
      files.push(new AttachmentBuilder(buf, { name }));
      if (!imageFile && a.contentType?.startsWith("image/")) imageFile = name;
    } catch {
      links.push(a.url);
      if (!imageUrl && a.contentType?.startsWith("image/")) imageUrl = a.url;
    }
  }

  return { files, links, imageFile, imageUrl };
}

function botonesVoto(sid, up = 0, down = 0) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`sug:up:${sid}`)
      .setLabel(`✅ ${up}`)
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`sug:down:${sid}`)
      .setLabel(`❌ ${down}`)
      .setStyle(ButtonStyle.Danger)
  );
}

function contenedorSugerencia(s) {
  const up = s.voters?.up?.length ?? 0;
  const down = s.voters?.down?.length ?? 0;
  const autor = s.authorTag ? `${s.authorTag}` : `<@${s.authorId}>`;

  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## 💡 Sugerencia #${pad(s.number)}\n` +
          `-# por ${autor} · <t:${Math.floor((s.createdAt ?? Date.now()) / 1000)}:R>`
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        s.content?.trim()
          ? s.content.slice(0, 3000)
          : "*(sugerencia con adjuntos)*"
      )
    );

  if (s.links?.length) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**📎 Adjuntos**\n${s.links.join("\n").slice(0, 900)}`
      )
    );
  }

  container
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `**👤 Autor** <@${s.authorId}>\n` +
          `**🗳️ Votación**\n✅ ${up} a favor · ❌ ${down} en contra`
      )
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        "-# Votá con ✅ o ❌ · Un voto por persona y no se puede cambiar"
      )
    )
    .addActionRowComponents(botonesVoto(s.id, up, down));

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

async function procesar(message) {
  if (!message.guild || !message.author || message.author.bot || message.system) return;

  const canal = await canalSugerencias(message.guild);
  if (!canal || message.channelId !== canal.id) return;

  const texto = message.content?.trim() ?? "";
  const adjuntos = [...message.attachments.values()];
  if (!texto && !adjuntos.length) return;

  // Si es dox o estafa, no se replica: lo maneja la seguridad.
  if (detectDox(texto)) return;
  if (
    motivoDeTexto(
      texto,
      LINK.test(texto),
      adjuntos.some((a) => a.contentType?.startsWith("image/"))
    )
  ) {
    return;
  }

  const g = tabla(message.guild.id);
  const number = g.suggestionCounter + 1;
  const sid = crypto.randomUUID();

  const { files, links } = await prepararAdjuntos(adjuntos);

  const s = {
    id: sid,
    messageId: null,
    channelId: canal.id,
    number,
    authorId: message.author.id,
    authorTag: message.author.tag,
    content: texto.slice(0, 3000),
    createdAt: Date.now(),
    status: "open",
    voters: { up: [], down: [] },
    links,
  };

  const enviado = await canal.send({
    ...contenedorSugerencia(s),
    files: files.length ? files : undefined,
    allowedMentions: { parse: [] },
  });

  s.messageId = enviado.id;

  silenciarBorrados([message.id]);
  const borrado = await message.delete().then(
    () => true,
    () => false
  );
  if (!borrado) {
    await canal
      .send({
        content: `⚠️ No pude borrar el mensaje original de <@${message.author.id}>.`,
        allowedMentions: { parse: [] },
      })
      .catch(() => {});
  }

  g.suggestionCounter = number;
  g.suggestions[sid] = s;
  g.suggestionStats.created++;

  if (Object.keys(g.suggestions).length > 500) {
    const viejos = Object.entries(g.suggestions).sort(
      (a, b) => (a[1].createdAt ?? 0) - (b[1].createdAt ?? 0)
    );
    for (const [key] of viejos.slice(0, 100)) delete g.suggestions[key];
  }
  saveState();
}

export async function handleSuggestionButton(interaction) {
  const [, direccion, sid] = interaction.customId.split(":");
  if ((direccion !== "up" && direccion !== "down") || !sid) return;

  const g = guildState(interaction.guildId);
  const s = g.suggestions?.[sid];

  if (!s) {
    return interaction.reply({
      content:
        "❌ No encontré el registro de esta sugerencia. Si el bot se redeployó sin volumen, se perdió el historial de votos.",
      flags: MessageFlags.Ephemeral,
    });
  }

  s.id ??= sid;
  if (s.status !== "open") {
    return interaction.reply({
      content: "Esta votación está cerrada.",
      flags: MessageFlags.Ephemeral,
    });
  }

  s.voters ??= { up: [], down: [] };
  s.voters.up ??= [];
  s.voters.down ??= [];

  if (s.voters.up.includes(interaction.user.id) || s.voters.down.includes(interaction.user.id)) {
    return interaction.reply({
      content: "🗳️ Ya votaste en esta sugerencia. El voto no se puede cambiar.",
      flags: MessageFlags.Ephemeral,
    });
  }

  s.voters[direccion].push(interaction.user.id);
  saveState();

  await interaction.message
    .edit({ components: contenedorSugerencia(s).components })
    .catch(() => {});

  return interaction.reply({
    content:
      direccion === "up"
        ? "✅ Voto **a favor** registrado. No se puede cambiar."
        : "❌ Voto **en contra** registrado. No se puede cambiar.",
    flags: MessageFlags.Ephemeral,
  });
}

export function initSuggestions(client) {
  client.on(Events.MessageCreate, (m) => {
    procesar(m).catch((e) => console.error("Error en sugerencias:", e));
  });
  console.log("💡 Sistema de sugerencias con votación iniciado.");
}

export const suggestionCommand = {
  data: new SlashCommandBuilder()
    .setName("sugerencias")
    .setDescription("Configura el canal de sugerencias y la votación automática")
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName("canal")
        .setDescription("Elige el canal donde los mensajes se convierten en sugerencias")
        .addChannelOption((o) =>
          o
            .setName("canal")
            .setDescription("Canal de sugerencias (vacío = ver el actual)")
            .addChannelTypes(0, 5)
            .setRequired(false)
        )
    )
    .addSubcommand((s) =>
      s.setName("stats").setDescription("Muestra cuántas sugerencias se publicaron")
    ),
  async execute(interaction) {
    const eph = { flags: MessageFlags.Ephemeral };
    const sub = interaction.options.getSubcommand();
    const g = guildState(interaction.guildId);

    if (sub === "canal") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: "Necesitás el permiso **Gestionar servidor**.",
          ...eph,
        });
      }

      const canal = interaction.options.getChannel("canal");
      const actual = await canalSugerencias(interaction.guild);

      if (!canal) {
        return interaction.reply({
          content: actual
            ? `💡 Canal de sugerencias actual: ${actual}`
            : "⚠️ No hay canal de sugerencias configurado.",
          ...eph,
        });
      }

      const permisos = canal.permissionsFor(interaction.guild.members.me);
      const faltan = [
        [PermissionFlagsBits.ViewChannel, "Ver canal"],
        [PermissionFlagsBits.SendMessages, "Enviar mensajes"],
        [PermissionFlagsBits.ManageMessages, "Gestionar mensajes (para borrar el original)"],
        [PermissionFlagsBits.EmbedLinks, "Insertar enlaces"],
      ]
        .filter(([f]) => !permisos?.has(f))
        .map(([, n]) => n);

      if (faltan.length) {
        return interaction.reply({
          content: `❌ Al bot le falta en ${canal}: **${faltan.join(", ")}**.`,
          ...eph,
        });
      }

      g.suggestionChannelId = canal.id;
      saveState();

      return interaction.reply({
        content:
          `✅ Canal de sugerencias: ${canal}.\n` +
          "Cada mensaje se convierte en una tarjeta con botones ✅ / ❌, y el original se borra.\n" +
          "El voto es único y no se puede cambiar.",
        ...eph,
      });
    }

    const stats = tabla(interaction.guildId);
    const actual = await canalSugerencias(interaction.guild);
    const ultimas = Object.values(stats.suggestions)
      .sort((a, b) => (b.number ?? 0) - (a.number ?? 0))
      .slice(0, 5)
      .map(
        (s) =>
          `#${pad(s.number)} · <@${s.authorId}> · ✅ ${
            s.voters?.up?.length ?? 0
          } / ❌ ${s.voters?.down?.length ?? 0}`
      )
      .join("\n");

    return interaction.reply({
      content:
        `**Canal:** ${actual ?? "⚠️ sin configurar"}\n` +
        `**Sugerencias creadas:** ${stats.suggestionStats.created}\n\n` +
        `**Últimas:**\n${ultimas || "Todavía no hay sugerencias."}`,
      ...eph,
    });
  },
};

/* --------------------------- comando solo OWNER --------------------------- */

function camposVotantes(ids, nombre) {
  const campos = [];
  let actual = "";
  let n = 0;

  for (const id of ids) {
    const mencion = `<@${id}>`;
    if ((actual ? actual.length + 1 : 0) + mencion.length > 950) {
      campos.push({
        name: n === 0 ? nombre : `${nombre} (cont.)`,
        value: actual || "—",
      });
      actual = "";
      n++;
    }
    actual += (actual ? " " : "") + mencion;
  }

  if (actual) {
    campos.push({
      name: n === 0 ? nombre : `${nombre} (cont.)`,
      value: actual,
    });
  }
  if (!campos.length) campos.push({ name: nombre, value: "Nadie" });
  return campos;
}

export const votesCommand = {
  data: new SlashCommandBuilder()
    .setName("votos")
    .setDescription("Ver quién votó cada sugerencia (solo OWNER_ID)")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false)
    .addIntegerOption((o) =>
      o
        .setName("numero")
        .setDescription("Número de sugerencia (vacío = últimas 10)")
        .setMinValue(1)
        .setRequired(false)
    ),
  async execute(interaction) {
    const eph = { flags: MessageFlags.Ephemeral };

    if (!config.ownerId) {
      return interaction.reply({
        content:
          "❌ Falta `OWNER_ID` en las variables de Railway. Sin eso no puedo verificar quién puede usar este comando.",
        ...eph,
      });
    }

    if (interaction.user.id !== config.ownerId) {
      return interaction.reply({
        content: "❌ Este comando es exclusivo del dueño del bot (`OWNER_ID`).",
        ...eph,
      });
    }

    const g = tabla(interaction.guildId);
    const todos = Object.values(g.suggestions).sort(
      (a, b) => (b.number ?? 0) - (a.number ?? 0)
    );
    const numero = interaction.options.getInteger("numero");

    if (!numero) {
      const lineas = todos.slice(0, 10).map((s) => {
        const url = urlMensaje(interaction.guildId, s);
        return (
          `**#${pad(s.number)}** · ✅ ${s.voters?.up?.length ?? 0} · ❌ ${
            s.voters?.down?.length ?? 0
          }` + (url ? ` · [ver](${url})` : "")
        );
      });

      return interaction.reply(
        v2FromEmbed(
          new EmbedBuilder()
            .setColor(COLOR)
            .setTitle("🗳️ Últimas votaciones")
            .setDescription(
              lineas.join("\n") ||
                "Todavía no hay sugerencias registradas."
            )
            .setFooter({ text: "Usá /votos numero:2 para ver los votantes" })
            .setTimestamp(),
          { ephemeral: true }
        )
      );
    }

    const s = todos.find((x) => x.number === numero);
    if (!s) {
      return interaction.reply({
        content: `No encontré la sugerencia **#${pad(numero)}**.`,
        ...eph,
      });
    }

    const up = s.voters?.up ?? [];
    const down = s.voters?.down ?? [];
    const url = urlMensaje(interaction.guildId, s);
    const embed = new EmbedBuilder()
      .setColor(COLOR)
      .setTitle(`🗳️ Votación · Sugerencia #${pad(s.number)}`)
      .setDescription(`> ${String(s.content || "(sin texto)").slice(0, 500)}`)
      .addFields(
        {
          name: "Resultado",
          value: `✅ **${up.length}** a favor\n❌ **${down.length}** en contra\nTotal: **${
            up.length + down.length
          }**`,
        },
        ...camposVotantes(up, `✅ A favor (${up.length})`).slice(0, 10),
        ...camposVotantes(down, `❌ En contra (${down.length})`).slice(0, 10)
      )
      .setFooter({ text: "Vista privada · Solo OWNER_ID" })
      .setTimestamp();

    if (url) {
      embed.addFields({
        name: "📄 Mensaje",
        value: `[Ir a la sugerencia](${url})`,
      });
    }

    return interaction.reply(v2FromEmbed(embed, { ephemeral: true }));
  },
};
