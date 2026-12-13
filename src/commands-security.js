import {
  EmbedBuilder,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { config } from "./config.js";
import { guildState } from "./store.js";
import { detectDox, motivoDeTexto } from "./security/patterns.js";
import { CATEGORIAS, logChannelId, logCfg } from "./logs.js";
import { estadoAntiDox, estaExento } from "./security/antidox.js";
import { v2FromEmbed } from "./ui.js";

const GOLD = 0xf1c40f;
const GREEN = 0x2ecc71;
const RED = 0xe74c3c;
const BLUE = 0x3498db;

function autorizado(interaction) {
  const uid = interaction.user.id;
  if (config.ownerId && uid === config.ownerId) return true;
  // El dueño del servidor y los administradores siempre pueden.
  if (interaction.guild?.ownerId === uid) return true;
  return interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false;
}

const seguridad = {
  data: new SlashCommandBuilder()
    .setName("seguridad")
    .setDescription("Estado y pruebas del sistema de seguridad")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) =>
      s.setName("estado").setDescription("Muestra el estado del antihack, antispam, anti-dox y logs")
    )
    .addSubcommand((s) =>
      s.setName("diagnostico").setDescription("Diagnóstico del anti-dox (intents, permisos y últimas detecciones)")
    )
    .addSubcommand((s) =>
      s
        .setName("probar")
        .setDescription("Prueba los detectores con un texto (no sanciona a nadie)")
        .addStringOption((o) =>
          o
            .setName("texto")
            .setDescription("Texto a analizar")
            .setRequired(true)
            .setMaxLength(1000)
        )
    ),
  async execute(interaction) {
    if (!autorizado(interaction)) {
      return interaction.reply({
        content: "Solo el dueño del bot o un administrador pueden usar esto.",
        flags: MessageFlags.Ephemeral,
      });
    }

    const eph = { flags: MessageFlags.Ephemeral };
    const sub = interaction.options.getSubcommand();

    if (sub === "diagnostico") {
      const d = estadoAntiDox();
      const me = interaction.guild.members.me;
      const logId = logChannelId(interaction.guildId);
      const log = await interaction.guild.channels.fetch(logId).catch(() => null);
      const permisosLog = log?.permissionsFor(me);
      const exento = estaExento(interaction.member);
      const intent = interaction.client.options.intents.has(
        GatewayIntentBits.MessageContent
      );

      const embed = new EmbedBuilder()
        .setColor(exento ? GOLD : GREEN)
        .setTitle("🔍 Diagnóstico anti-dox")
        .addFields(
          {
            name: "Intent de mensajes",
            value: intent
              ? "✅ Message Content activo"
              : "❌ Falta Message Content Intent",
            inline: true,
          },
          {
            name: "Módulo anti-dox",
            value: d.iniciado ? "✅ Iniciado y escuchando" : "❌ No iniciado",
            inline: true,
          },
          {
            name: "Tu cuenta",
            value: exento
              ? "⚠️ **Exenta** (staff/admin/dueño): tus mensajes NO disparan el anti-dox. Probá con una cuenta normal."
              : "✅ No exenta: tus mensajes sí se analizan.",
          },
          {
            name: "Bot",
            value: `Rol: **${me.roles.highest.name}** (pos. ${me.roles.highest.position})\nPuede banear: ${
              me.permissions.has(PermissionFlagsBits.BanMembers) ? "✅" : "❌"
            }`,
            inline: true,
          },
          {
            name: "Canal de logs",
            value: log
              ? `<#${log.id}> · ${
                  ["ViewChannel", "SendMessages", "EmbedLinks"].every((p) =>
                    permisosLog?.has(PermissionFlagsBits[p])
                  )
                    ? "✅ puede escribir"
                    : "❌ faltan permisos"
                }`
              : "❌ no encontrado",
            inline: true,
          },
          {
            name: "Últimas detecciones",
            value: d.ultimas.length
              ? d.ultimas
                  .map(
                    (x) =>
                      `<t:${Math.floor(x.ts / 1000)}:R> · ${x.tag} · ${x.tipo} · <#${x.canal}>`
                  )
                  .join("\n")
              : "Todavía ninguna.",
          },
          {
            name: "Últimos errores",
            value: d.errores.length
              ? d.errores
                  .map((x) => `<t:${Math.floor(x.ts / 1000)}:R> · ${x.error}`)
                  .join("\n")
                  .slice(0, 1000)
              : "Ninguno.",
          }
        )
        .setFooter({
          text: "Si tu cuenta está exenta, el anti-dox no actúa sobre vos: es intencional.",
        });

      return interaction.reply(v2FromEmbed(embed, { ephemeral: true }));
    }

    if (sub === "probar") {
      const texto = interaction.options.getString("texto");
      const hayLink = /https?:\/\/|(?:^|\s)www\.|discord\.gg\//i.test(texto);
      const dox = detectDox(texto);
      const estafa = motivoDeTexto(texto, hayLink, false);

      const embed = new EmbedBuilder()
        .setColor(dox ? RED : estafa ? GOLD : GREEN)
        .setTitle("🧪 Resultado del análisis")
        .addFields(
          {
            name: "🚫 Anti-dox",
            value: dox
              ? `**DETECTADO** — ${dox.tipo}\n\`${dox.evidencia.replace(/`/g, "'")}\`\nAcción: ban inmediato.`
              : "No se detectaron datos personales.",
          },
          {
            name: "🛡️ Anti-estafa",
            value: estafa
              ? `**DETECTADO** — ${estafa}\nAcción: borrar + aislar 1 hora.`
              : "No se detectó estafa.",
          }
        )
        .setFooter({ text: "Prueba: no se aplicó ninguna sanción." });

      return interaction.reply(v2FromEmbed(embed, { ephemeral: true }));
    }

    const g = guildState(interaction.guildId);
    const stats = g.stats ?? {};
    const c = logCfg(interaction.guildId);
    const logId = logChannelId(interaction.guildId);

    const embed = new EmbedBuilder()
      .setColor(BLUE)
      .setTitle("🛡️ Seguridad de NovaCentinel")
      .setDescription(
        "**Módulos siempre activos:**\n" +
          `🛰️ Antihack (estafas/cuentas hackeadas): 🟢 ON · OCR: ${
            config.security.ocr ? "🟢 ON" : "🔴 OFF"
          }\n` +
          "🧹 Antispam (ráfagas/repetidos): 🟢 ON\n" +
          "🚫 Anti-dox (DNI/CUIL/CUIT/teléfono/dirección/nombre): 🟢 ON · Acción: **ban**\n\n" +
          "**Staff exento:** dueño, administradores, moderadores y roles de staff."
      )
      .addFields(
        {
          name: "📋 Logs",
          value: `${c.enabled ? "🟢 activos" : "🔴 pausados"}\nCanal: <#${logId}>\nCategorías: ${
            c.categories.map((x) => CATEGORIAS[x] ?? x).join(", ") || "ninguna"
          }`,
        },
        {
          name: "👑 Owner configurado",
          value: config.ownerId ? `<@${config.ownerId}> (\`${config.ownerId}\`)` : "*(no definido)*",
        },
        {
          name: "📊 Sanciones",
          value:
            `Estafas: **${stats.scam ?? 0}**\n` +
            `Spam: **${stats.spam ?? 0}**\n` +
            `Dox: **${stats.dox ?? 0}**\n` +
            `Imágenes de estafa memorizadas: **${(g.scamHashes ?? []).length}**`,
        }
      )
      .setTimestamp();

    return interaction.reply(v2FromEmbed(embed, { ephemeral: true }));
  },
};

export const securityCommands = [seguridad];
