import { z } from 'zod';
import { CHAT_POLICIES, PUBLISH_POLICIES, QA_POLICIES } from '@/lib/audience';
import { VOICE_LANGUAGES } from '@/lib/providers';
import { TRANSLATION_ENGINES, TRANSLATION_MODES } from '@/lib/translation';
import { MAX_TRANSLATION_VOICES, VOICE_ID_PATTERN } from '@/lib/translation';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './security/password';

export const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'login',
  'signup',
  'dashboard',
  'static',
  'assets',
  'livekit',
  'mail',
  'smtp',
  'status',
  'help',
  'support',
  'root',
  'superadmin',
]);

const displayName = z.string().trim().min(1, 'Informe um nome').max(80, 'Nome muito longo');
const email = z.string().trim().toLowerCase().max(254).email('E-mail inválido');
const password = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `A senha precisa de pelo menos ${PASSWORD_MIN_LENGTH} caracteres`)
  .max(PASSWORD_MAX_LENGTH, 'Senha muito longa');

export const tenantSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/, 'Use letras minúsculas, números e hífen (até 40)')
  .refine((s) => !RESERVED_SLUGS.has(s), 'Este endereço é reservado');

export const roomSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/, 'Use letras minúsculas, números e hífen (até 64)');

export const signupInput = z.object({
  organization: z.string().trim().min(1, 'Informe o nome da organização').max(80),
  slug: tenantSlug,
  name: displayName,
  email,
  password,
});

export const loginInput = z.object({
  email,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});

const challengeToken = z.string().min(20).max(100);
const otpCode = z.string().trim().min(6, 'Digite o código').max(20);
/** What the browser hands back from a passkey; the WebAuthn library checks the rest. */
const passkeyResponse = z.looseObject({
  id: z.string().min(16).max(1400),
  rawId: z.string().min(16).max(1400),
  type: z.literal('public-key'),
  response: z.looseObject({}),
});
const passkeyName = z.string().trim().min(1, 'Dê um nome para a passkey').max(60);
const reauthPassword = z.string().min(1, 'Digite sua senha').max(PASSWORD_MAX_LENGTH);

/** The second step of signing in, and setting one up when the organization requires it. */
export const mfaInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('send-email'), token: challengeToken }),
  z.object({ action: z.literal('passkey-options'), token: challengeToken }),
  z.object({
    action: z.literal('verify-code'),
    token: challengeToken,
    method: z.enum(['totp', 'recovery', 'email']),
    code: otpCode,
  }),
  z.object({ action: z.literal('verify-passkey'), token: challengeToken, response: passkeyResponse }),
  z.object({ action: z.literal('enroll-totp'), token: challengeToken }),
  z.object({ action: z.literal('enroll-totp-confirm'), token: challengeToken, code: otpCode }),
  z.object({ action: z.literal('enroll-passkey-options'), token: challengeToken }),
  z.object({
    action: z.literal('enroll-passkey'),
    token: challengeToken,
    response: passkeyResponse,
    name: passkeyName,
  }),
  z.object({ action: z.literal('enroll-email'), token: challengeToken }),
  z.object({ action: z.literal('enroll-email-confirm'), token: challengeToken, code: otpCode }),
]);

export const passkeyLoginInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('options') }),
  z.object({ action: z.literal('verify'), token: challengeToken, response: passkeyResponse }),
]);

/** "Minha conta" → security. */
export const accountSecurityInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('totp-start') }),
  z.object({ action: z.literal('totp-confirm'), code: otpCode }),
  z.object({ action: z.literal('totp-disable'), password: reauthPassword }),
  z.object({ action: z.literal('passkey-options') }),
  z.object({
    action: z.literal('passkey-add'),
    token: challengeToken,
    response: passkeyResponse,
    name: passkeyName,
  }),
  z.object({ action: z.literal('passkey-rename'), id: z.string().min(16).max(1400), name: passkeyName }),
  z.object({
    action: z.literal('passkey-remove'),
    id: z.string().min(16).max(1400),
    password: reauthPassword,
  }),
  z.object({ action: z.literal('email-start') }),
  z.object({ action: z.literal('email-confirm'), token: challengeToken, code: otpCode }),
  z.object({ action: z.literal('email-disable'), password: reauthPassword }),
  z.object({ action: z.literal('recovery-regenerate'), password: reauthPassword }),
  z.object({
    action: z.literal('session-revoke'),
    id: z.union([z.literal('others'), z.string().regex(/^[0-9a-f]{16}$/)]),
  }),
]);

export const requireMfaInput = z.object({ required: z.boolean() });

/** The organization's policies an admin changes from the security panel. */
export const securityPolicyInput = z
  .object({
    required: z.boolean().optional(),
    requireHistory: z.boolean().optional(),
  })
  .strict()
  .refine((p) => p.required !== undefined || p.requireHistory !== undefined, 'Nada para alterar');

const smtpServer = z.object({
  host: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Informe o servidor SMTP')
    .max(253)
    .regex(
      /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$|^[0-9a-f:.]+$/,
      'Servidor SMTP inválido',
    ),
  port: z.number({ error: 'Informe a porta' }).int().min(1).max(65535),
  security: z.enum(['tls', 'starttls', 'none'], { error: 'Escolha a segurança da conexão' }),
  username: z.string().trim().max(254).default(''),
  /** Left out to keep the saved one. */
  password: z.string().max(500).optional(),
  fromEmail: email,
  fromName: z.string().trim().max(80).default(''),
  replyTo: email.nullable().default(null),
});

export const tenantSmtpInput = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('platform') }),
  z.object({ mode: z.literal('off') }),
  smtpServer.extend({ mode: z.literal('custom') }),
]);

export const platformSmtpInput = smtpServer.extend({ offerToTenants: z.boolean().default(true) });

export const smtpTestInput = z.object({ to: email.optional() });

export const ROOM_ACCESS = ['open', 'trusted', 'restricted'] as const;
export const roomAccess = z.enum(ROOM_ACCESS);
export const COLLAB_POLICIES = ['everyone', 'moderators'] as const;
export const collabPolicy = z.enum(COLLAB_POLICIES);
/** Who may write in the chat and who may publish audio/video/screen. */
export const chatPolicy = z.enum(CHAT_POLICIES);
export const publishPolicy = z.enum(PUBLISH_POLICIES);
export const qaPolicy = z.enum(QA_POLICIES);
export const MAX_ROOM_INVITES = 200;
/** The agents in a room (checkboxes); empty means no AI. */
export const roomAgentIds = z.array(z.string().uuid()).max(4, 'Até 4 assistentes de IA por sala');

/** Replaces a room's invite list; duplicates and letter case are folded. */
export const roomInvitesInput = z.object({
  emails: z
    .array(email)
    .max(MAX_ROOM_INVITES, `Até ${MAX_ROOM_INVITES} convidados por sala`)
    .transform((list) => [...new Set(list)]),
});

const roomPassword = z.string().min(4, 'A senha da sala precisa de pelo menos 4 caracteres').max(128);

export const createRoomInput = z.object({
  name: z.string().trim().min(1, 'Informe o nome da sala').max(80),
  slug: roomSlug.optional(),
  password: roomPassword.optional(),
  allowGuests: z.boolean().default(true),
  access: roomAccess.default('trusted'),
  boardPolicy: collabPolicy.default('everyone'),
  pollsPolicy: collabPolicy.default('everyone'),
  chatPolicy: chatPolicy.default('everyone'),
  publishPolicy: publishPolicy.default('everyone'),
  qaPolicy: qaPolicy.default('off'),
  thinkingSound: z.boolean().default(true),
  agentActions: z.boolean().default(true),
  /** Transcribe the whole meeting; live captions stay optional per viewer. */
  autoTranscript: z.boolean().default(false),
  /** Keep the meeting's chat and speech in the history (the organization may force it). */
  autoHistory: z.boolean().default(false),
  /** Global source switches; the tier publish policy still applies on top. */
  allowAudio: z.boolean().default(true),
  allowVideo: z.boolean().default(true),
  allowScreen: z.boolean().default(true),
  /** Image attachments in the in-call chat. */
  chatImages: z.boolean().default(true),
  /** Live translation: one engine per room, languages offered to viewers. */
  translationMode: z.enum(TRANSLATION_MODES).default('off'),
  translationEngine: z.enum(TRANSLATION_ENGINES).default('fish'),
  translationLanguages: z.array(z.enum(VOICE_LANGUAGES)).max(VOICE_LANGUAGES.length).default([]),
  agentEnabled: z.boolean().default(false),
  agentId: z.string().uuid().nullable().optional(),
  agentIds: roomAgentIds.optional(),
  maxParticipants: z.number().int().min(2).max(1000).optional(),
  /** A studio (stage + backstage, like StreamYard) instead of a meeting. */
  studio: z.boolean().default(false),
});

export const updateRoomInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    password: roomPassword.nullable(),
    allowGuests: z.boolean(),
    access: roomAccess,
    locked: z.boolean(),
    boardPolicy: collabPolicy,
    pollsPolicy: collabPolicy,
    chatPolicy,
    publishPolicy,
    qaPolicy,
    thinkingSound: z.boolean(),
    agentActions: z.boolean(),
    autoTranscript: z.boolean(),
    autoHistory: z.boolean(),
    allowAudio: z.boolean(),
    allowVideo: z.boolean(),
    allowScreen: z.boolean(),
    chatImages: z.boolean(),
    translationMode: z.enum(TRANSLATION_MODES),
    translationEngine: z.enum(TRANSLATION_ENGINES),
    translationLanguages: z.array(z.enum(VOICE_LANGUAGES)).max(VOICE_LANGUAGES.length),
    agentEnabled: z.boolean(),
    agentId: z.string().uuid().nullable(),
    agentIds: roomAgentIds,
    maxParticipants: z.number().int().min(2).max(1000).nullable(),
    studio: z.boolean(),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nada para alterar');

/** The platform's Google OAuth client (Google Cloud Console → Credentials → OAuth client ID). */
export const platformGoogleInput = z
  .object({
    clientId: z
      .string()
      .trim()
      .regex(
        /^[0-9]{6,30}-[a-z0-9]{8,64}\.apps\.googleusercontent\.com$/,
        'Client ID inválido: copie o que termina em .apps.googleusercontent.com',
      ),
    /** Leave empty to keep the saved one. */
    clientSecret: z
      .string()
      .trim()
      .min(10, 'Client Secret inválido')
      .max(200, 'Client Secret inválido')
      .regex(/^[A-Za-z0-9_-]+$/, 'Client Secret inválido')
      .optional()
      .or(z.literal('').transform(() => undefined)),
  })
  .strict();

/** S3 or a compatible service (R2, Wasabi, B2, MinIO) for an organization's recordings. */
export const s3StorageInput = z
  .object({
    /** Empty for AWS itself; https:// for compatible services. */
    endpoint: z
      .string()
      .trim()
      .max(300)
      .nullable()
      .transform((v) => v || null),
    region: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{2,30}$/, 'Região inválida (ex.: us-east-1, sa-east-1 ou auto)'),
    bucket: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'Nome de bucket inválido'),
    prefix: z
      .string()
      .trim()
      .max(200)
      .regex(/^[A-Za-z0-9._\-/ ]*$/, 'Use letras, números, "-", "_", "." e "/" na pasta')
      .refine((p) => !p.split('/').includes('..'), 'Pasta inválida')
      .transform((p) => p.replace(/^\/+|\/+$/g, '')),
    pathStyle: z.boolean(),
    accessKey: z.string().trim().min(3, 'Informe a chave de acesso').max(200),
    /** Leave empty to keep the saved one (same access key only). */
    secretKey: z
      .string()
      .min(8, 'Chave secreta muito curta')
      .max(200)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    keepLocal: z.boolean({ error: 'Escolha se uma cópia fica no servidor' }),
  })
  .strict();

export const driveStartInput = z
  .object({
    folderName: z.string().trim().min(1, 'Informe o nome da pasta').max(120),
    keepLocal: z.boolean({ error: 'Escolha se uma cópia fica no servidor' }),
  })
  .strict();

export const keepLocalInput = z.object({ keepLocal: z.boolean() }).strict();

/** A live destination on any RTMP server; the key is sealed and never shown again. */
export const rtmpDestinationInput = z
  .object({
    name: z.string().trim().min(1, 'Dê um nome ao destino').max(80),
    url: z.string().trim().min(1, 'Informe o endereço do servidor').max(300),
    streamKey: z
      .string()
      .trim()
      .regex(/^[\x21-\x7e]{1,300}$/, 'Chave de transmissão inválida'),
  })
  .strict();

export const youtubeStartInput = z.object({ name: z.string().trim().max(80).default('') }).strict();

/** YouTube refuses "<" and ">" in a live's title and description. */
const youtubeText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((v) => !/[<>]/.test(v), 'Não use os caracteres < e > no título ou na descrição');

export const liveStartInput = z
  .object({
    destinationIds: z
      .array(z.string().uuid())
      .min(1, 'Escolha pelo menos um destino')
      .max(5, 'Até 5 destinos ao mesmo tempo')
      .transform((ids) => [...new Set(ids)]),
    title: youtubeText(100).pipe(z.string().min(1, 'Informe o título da live')),
    description: youtubeText(5000).default(''),
    privacy: z.enum(['public', 'unlisted', 'private']).optional(),
  })
  .strict();

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida');

const studioBox = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  w: z.number().min(2).max(100),
  h: z.number().min(2).max(100),
});

const studioSourceBase = {
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  name: z.string().trim().min(1).max(60),
  visible: z.boolean(),
  z: z.number().min(0).max(100),
  opacity: z.number().min(0).max(1),
  box: studioBox,
};

const studioSource = z.discriminatedUnion('type', [
  z
    .object({
      ...studioSourceBase,
      type: z.literal('browser'),
      url: z
        .string()
        .trim()
        .max(2000)
        .refine((v) => v.startsWith('https://'), 'Use um endereço https://'),
      muted: z.boolean(),
    })
    .strict(),
  z
    .object({
      ...studioSourceBase,
      type: z.literal('image'),
      url: z
        .string()
        .trim()
        .max(2000)
        .refine((v) => v.startsWith('https://'), 'Use um endereço https://'),
    })
    .strict(),
  z
    .object({
      ...studioSourceBase,
      type: z.literal('video'),
      url: z
        .string()
        .trim()
        .max(2000)
        .refine((v) => v.startsWith('https://'), 'Use um endereço https://'),
      loop: z.boolean(),
      muted: z.boolean(),
      fit: z.enum(['contain', 'cover']),
      volume: z.number().min(0).max(1).default(1),
      playing: z.boolean().default(true),
      startedAt: z.number().finite().nullable().default(null),
      offset: z.number().min(0).max(86_400).default(0),
      duration: z.number().min(0).max(86_400).nullable().default(null),
      nextId: z
        .string()
        .regex(/^[A-Za-z0-9_-]{1,40}$/)
        .nullable()
        .default(null),
    })
    .strict(),
  z
    .object({
      ...studioSourceBase,
      type: z.literal('text'),
      text: z.string().trim().min(1).max(500),
      variant: z.enum(['plain', 'lower']),
      subtext: z.string().trim().max(120),
      color: z.string().regex(/^#[0-9a-fA-F]{6,8}$/),
      background: z.string().regex(/^#[0-9a-fA-F]{6,8}$/),
      align: z.enum(['left', 'center', 'right']),
      size: z.number().min(12).max(96),
    })
    .strict(),
  z
    .object({
      ...studioSourceBase,
      type: z.literal('clock'),
      format: z.enum(['time', 'seconds', 'date']),
      color: z.string().regex(/^#[0-9a-fA-F]{6,8}$/),
      background: z.string().regex(/^#[0-9a-fA-F]{6,8}$/),
      align: z.enum(['left', 'center', 'right']),
      size: z.number().min(12).max(96),
    })
    .strict(),
]);

const studioSceneBody = z.object({
  layout: z.enum(['solo', 'grid', 'leader', 'screen', 'pip']),
  stage: z
    .array(z.string().min(1).max(200))
    .max(9, 'Até 9 pessoas no palco')
    .transform((s) => [...new Set(s)]),
  screen: z.string().min(1).max(200).nullable(),
  banners: z
    .array(
      z
        .object({
          id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
          text: z
            .string()
            .trim()
            .min(1, 'Escreva o texto do banner')
            .max(200, 'Banner muito longo (máx. 200)'),
          style: z.enum(['bar', 'ticker']),
        })
        .strict(),
    )
    .max(20, 'Até 20 banners'),
  banner: z.string().max(40).nullable(),
  names: z.boolean(),
  brand: z
    .object({
      color: hexColor,
      background: hexColor,
      logo: z
        .string()
        .trim()
        .max(500)
        .refine((v) => v.startsWith('https://'), 'Use um endereço https:// para o logo')
        .nullable(),
    })
    .strict(),
  pipCorner: z.enum(['br', 'bl', 'tr', 'tl']).default('br'),
  pipSize: z.enum(['sm', 'md', 'lg']).default('md'),
  sources: z.array(studioSource).max(16).default([]),
});

/** The studio stage the producer sets (scenes + program/preview; see lib/studio.ts). */
export const studioStateInput = z
  .object({
    scenes: z
      .array(
        studioSceneBody
          .extend({
            id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
            name: z.string().trim().min(1).max(40),
          })
          .strict()
          .refine((s) => s.banner === null || s.banners.some((b) => b.id === s.banner), 'Banner inexistente'),
      )
      .min(1)
      .max(12),
    programId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    previewId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    transition: z.enum(['cut', 'fade']).default('cut'),
    vertical: z.boolean().default(false),
    guides: z.boolean().default(false),
  })
  .strict()
  .refine((s) => s.scenes.some((c) => c.id === s.programId), 'Cena ao vivo inválida')
  .refine((s) => s.scenes.some((c) => c.id === s.previewId), 'Cena de montagem inválida');

/** What any moderator of the meeting may change while it runs (the rest stays the organizer's). */
export const meetingControlsInput = z
  .object({
    boardPolicy: collabPolicy,
    pollsPolicy: collabPolicy,
    chatPolicy,
    publishPolicy,
    qaPolicy,
    locked: z.boolean(),
    thinkingSound: z.boolean(),
    agentActions: z.boolean(),
    autoTranscript: z.boolean(),
    autoHistory: z.boolean(),
    allowAudio: z.boolean(),
    allowVideo: z.boolean(),
    allowScreen: z.boolean(),
    chatImages: z.boolean(),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nada para alterar');

export const moderationInput = z.object({
  action: z.enum([
    'mute',
    'unmute',
    'mute_all',
    'remove',
    'promote',
    'demote',
    'promote_speaker',
    'demote_speaker',
    'stop_screen',
    'stop_screen_all',
    'stop_video',
    'block_mic',
    'unblock_mic',
    'close_room',
  ]),
  identity: z.string().min(1).max(200).optional(),
});

/** A public chat message the sender hands to the server so the meeting history has it. */
export const chatMessageInput = z
  .object({
    /** LiveKit's stream id: the same id is used to remove it for everyone. */
    id: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(2000),
  })
  .strict();

/** The organization's transcription account (an existing speech integration and model). */
export const transcriptionSettingsInput = z
  .object({
    integrationId: z.string().uuid().nullable(),
    model: z.string().trim().min(1).max(100).nullable(),
  })
  .strict();

export const agentChatInput = z
  .object({
    /** `<tenant>.<slug>` (a breakout adds `~N`); the message belongs to the main meeting. */
    room: z.string().regex(/^[0-9a-f-]{36}\.[a-z0-9-]{1,64}(?:~\d+)?$/),
    /** LiveKit's text-stream id, shared with the browser so deletion stays in sync. */
    id: z.string().trim().min(1).max(200),
    text: z.string().trim().min(1).max(2000),
  })
  .strict();

/** A question from the audience; the join token proves who asked. */
export const questionInput = z.object({
  question: z.string().trim().min(3, 'Escreva a pergunta').max(500, 'Pergunta muito longa'),
});

/** A moderator answering or hiding a question. */
export const answerQuestionInput = z.object({
  id: z.string().uuid(),
  status: z.enum(['answered', 'hidden']),
  answer: z.string().trim().min(1).max(1000).optional(),
});

export const lobbyStatusInput = z.object({
  id: z.string().uuid(),
  secret: z.string().min(20).max(100),
});

/** Built-in or custom org role key (never LiveKit guest/moderator/participant). */
const role = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,31}$/, 'Papel inválido')
  .refine((k) => !['guest', 'moderator', 'participant'].includes(k), 'Papel inválido');

export const createUserInput = z.object({ name: displayName, email, password, role });

export const orgRoleCreateInput = z.object({
  key: role,
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).optional(),
  permissions: z.array(z.string().min(3).max(80)).max(50),
});

export const orgRolePermissionsInput = z.object({
  permissions: z.array(z.string().min(3).max(80)).max(50),
});

export const superadminGrantInput = z.object({
  userId: z.string().uuid(),
});

export const updateUserInput = z
  .object({
    name: displayName,
    role,
    status: z.enum(['active', 'disabled']),
    password,
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nada para alterar');

export const brandingInput = z.object({
  productName: z.string().trim().min(1, 'Informe o nome do produto').max(60),
  defaultLocale: z.enum(['pt-BR', 'en', 'es']).default('pt-BR'),
  primaryColor: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/, 'Use uma cor no formato #RRGGBB'),
  logoUrl: z
    .string()
    .trim()
    .max(500)
    .regex(/^https:\/\/[^\s"'<>]+$/, 'O logo precisa ser um endereço https://')
    .nullable(),
});

export const domainInput = z.object({
  hostname: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(
      /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
      'Informe um domínio válido, como reuniao.suaempresa.com.br',
    ),
});

export const tenantAdminInput = z
  .object({
    status: z.enum(['active', 'suspended']),
    plan: z.enum(['free', 'pro', 'enterprise']),
    limits: z.record(z.string(), z.unknown()),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nada para alterar');

/** Remove people, mute microphones, answer the waiting room, switch cameras off, record. */
export const AGENT_MODERATION_TOOLS = ['remove', 'mute', 'mute_all', 'lobby', 'camera', 'record'] as const;
/** What in the meeting an agent may look at when asked. */
/** What the agent may look at, and "present": writing its own topics on the whiteboard. */
export const AGENT_PERCEPTION = ['board', 'polls', 'screen', 'present'] as const;
/** What an agent does for the meeting: minutes, "what did I miss?", a private copilot, metrics. */
export const AGENT_INSIGHTS = ['minutes', 'catchup', 'copilot', 'metrics', 'workspace'] as const;
/** Who may use the copilot and see the metrics. */
export const INSIGHTS_ACCESS = ['moderators', 'managers'] as const;

export const agentModerationInput = z.object({
  room: z.string().min(3).max(200),
  action: z.enum(['remove', 'mute', 'mute_all', 'camera', 'admit', 'deny', 'record_start', 'record_stop']),
  /** A participant identity (remove, mute) or a waiting-room request id (admit, deny). */
  target: z.string().min(1).max(200),
  /** The moderator who asked, when someone asked. */
  requestedBy: z.string().min(1).max(200).optional(),
  /** The admin rule the agent applied, when it acted on its own. */
  rule: z.string().trim().max(500).optional(),
});

const voiceRef = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{4,64}$/, 'ID de voz inválido');

export const agentInput = z.object({
  name: z.string().trim().min(1, 'Informe o nome do agente').max(60),
  description: z.string().trim().max(160, 'Descrição muito longa (máx. 160 caracteres)').default(''),
  instructions: z.string().trim().min(1, 'Descreva quem é o agente e como ele deve agir').max(20000),
  knowledge: z
    .string()
    .trim()
    .max(100000, 'Base de conhecimento muito grande (máx. 100 mil caracteres)')
    .default(''),
  greeting: z.string().trim().max(500).default(''),
  /**
   * The speaking provider's voice per language the agent answers in (pt, en, es). Nothing is
   * inherited from the server: providers, models and at least one voice are always chosen here.
   */
  voices: z
    .object(
      { pt: voiceRef.optional(), en: voiceRef.optional(), es: voiceRef.optional() },
      {
        error: 'Informe o ID da voz de pelo menos um idioma',
      },
    )
    .strict()
    .refine((v) => Object.keys(v).length > 0, 'Informe o ID da voz de pelo menos um idioma'),
  ttsModel: z
    .string({ error: 'Escolha o modelo de voz' })
    .trim()
    .regex(/^[a-z0-9._-]{1,40}$/, 'Escolha o modelo de voz'),
  sttModel: z
    .string({ error: 'Escolha o modelo de transcrição' })
    .trim()
    .regex(/^[a-z0-9._-]{1,60}$/, 'Escolha o modelo de transcrição'),
  llmModel: z.string({ error: 'Escolha o modelo de LLM' }).trim().min(1, 'Escolha o modelo de LLM').max(120),
  /** How the LLM answers: chosen per agent, nothing comes from the server. */
  llmTemperature: z
    .number({ error: 'Escolha a temperatura do LLM (0 a 2)' })
    .min(0, 'Escolha a temperatura do LLM (0 a 2)')
    .max(2, 'Escolha a temperatura do LLM (0 a 2)'),
  llmMaxTokens: z
    .number({ error: 'Escolha o tamanho máximo da resposta (16 a 8192 tokens)' })
    .int('Escolha o tamanho máximo da resposta (16 a 8192 tokens)')
    .min(16, 'Escolha o tamanho máximo da resposta (16 a 8192 tokens)')
    .max(8192, 'Escolha o tamanho máximo da resposta (16 a 8192 tokens)'),
  llmTimeoutS: z
    .number({ error: 'Escolha o tempo limite do LLM (1 a 120 segundos)' })
    .int('Escolha o tempo limite do LLM (1 a 120 segundos)')
    .min(1, 'Escolha o tempo limite do LLM (1 a 120 segundos)')
    .max(120, 'Escolha o tempo limite do LLM (1 a 120 segundos)'),
  /** The typing sound while it thinks (0 turns it off; each room can still switch it off). */
  thinkingVolume: z
    .number({ error: 'Escolha o volume do som de digitação (0 a 1)' })
    .min(0, 'Escolha o volume do som de digitação (0 a 1)')
    .max(1, 'Escolha o volume do som de digitação (0 a 1)'),
  /** Fish Audio only (required with it, checked with the provider): speed against quality. */
  ttsLatency: z.enum(['low', 'balanced', 'normal']).nullable().optional(),
  listenMode: z.enum(['everyone', 'moderators', 'members']).default('everyone'),
  respondMode: z.enum(['always', 'when_named']).default('always'),
  mutePolicy: z.enum(['everyone', 'moderators', 'disabled']).default('everyone'),
  /** What the agent may do to other people in a meeting (nothing unless turned on). */
  moderationTools: z
    .array(z.enum(AGENT_MODERATION_TOOLS))
    .max(AGENT_MODERATION_TOOLS.length)
    .default([])
    .transform((list) => [...new Set(list)]),
  insights: z
    .array(z.enum(AGENT_INSIGHTS))
    .max(AGENT_INSIGHTS.length)
    .default([])
    .transform((list) => [...new Set(list)]),
  insightsAccess: z.enum(INSIGHTS_ACCESS).default('moderators'),
  /** Optional: where the minutes are also POSTed as JSON (checked like any tool URL). */
  minutesWebhook: z
    .string()
    .trim()
    .max(2000, 'URL muito longa')
    .refine((v) => !v || /^https?:\/\/[^\s/?#]+/.test(v), 'Use uma URL https://')
    .nullable()
    .default(null)
    .transform((v) => v || null),
  /** Knowledge bases (RAG) it looks things up in. */
  knowledgeBaseIds: z.array(z.string().uuid()).max(10, 'Até 10 bases por agente').default([]),
  /** Style rules it always follows (part of its training, for any LLM). */
  styleRules: z.string().trim().max(2000, 'Regras de estilo muito longas (máx. 2000 caracteres)').default(''),
  /** What in the meeting it may look at: the whiteboard, polls, shared screens. */
  perception: z
    .array(z.enum(AGENT_PERCEPTION))
    .max(AGENT_PERCEPTION.length)
    .default([])
    .transform((list) => [...new Set(list)]),
  /** The admin's rules for when the agent acts on its own (e.g. who to let in). */
  moderationRules: z.string().trim().max(4000, 'Regras muito longas (máx. 4000 caracteres)').default(''),
  /** Saved provider credentials (Integrações): required, there is no server fallback. */
  llmIntegrationId: z.string({ error: 'Escolha a integração de LLM' }).uuid('Escolha a integração de LLM'),
  /** Speaking (TTS) and listening (STT) are chosen separately: any provider for each. */
  ttsIntegrationId: z.string({ error: 'Escolha a integração de voz' }).uuid('Escolha a integração de voz'),
  sttIntegrationId: z
    .string({ error: 'Escolha a integração de transcrição' })
    .uuid('Escolha a integração de transcrição'),
});

const integrationName = z.string().trim().min(1, 'Dê um nome para a integração').max(60);
const apiKey = z.string().trim().min(8, 'Chave muito curta').max(512).optional();
const modelId = z.string().trim().min(1).max(120);

export const integrationInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('llm'),
    name: integrationName,
    baseUrl: z.string().trim().min(1, 'Informe a URL da API').max(300),
    apiKey,
    defaultModel: modelId,
    models: z.array(modelId).max(500).default([]),
  }),
  z.object({ kind: z.literal('fish'), name: integrationName, apiKey }),
  z.object({ kind: z.literal('deepgram'), name: integrationName, apiKey }),
  z.object({ kind: z.literal('elevenlabs'), name: integrationName, apiKey }),
  /** OpenAI-compatible /embeddings (OpenAI, Mistral, Jina, Voyage, Together, Ollama behind https…). */
  z.object({
    kind: z.literal('embedding'),
    name: integrationName,
    baseUrl: z.string().trim().min(1, 'Informe a URL da API').max(300),
    apiKey,
    defaultModel: modelId,
  }),
  /** Cohere, Jina, Voyage or any /rerank API with the same shape. */
  z.object({
    kind: z.literal('rerank'),
    name: integrationName,
    baseUrl: z.string().trim().min(1, 'Informe a URL da API').max(300),
    apiKey,
    defaultModel: modelId,
  }),
]);

/** "Escolher voz" in the agent form: a search in the voices of a saved speech key. */
export const voiceSearchInput = z.object({
  query: z.string().trim().max(80).default(''),
  scope: z.enum(['mine', 'public']).default('mine'),
  language: z.enum(VOICE_LANGUAGES).optional(),
  /** Fish Audio's public library: only voices whose owner granted the rights. */
  licensed: z.boolean().default(true),
});

/** "Buscar modelos" while the form is still open: the typed key, or the saved one when editing. */
export const modelDiscoveryInput = z.object({
  kind: z.enum(['llm', 'embedding']),
  baseUrl: z.string().trim().min(1, 'Informe a URL da API').max(300),
  apiKey,
  /** Absent (or null) while the integration is new: then the typed key is used. */
  integrationId: z.string().uuid().nullish(),
});

export const meetingInput = z.object({
  roomSlug,
  title: z.string().trim().min(1, 'Informe o título da reunião').max(120),
  description: z.string().trim().max(2000).default(''),
  startsAt: z.string().datetime({ offset: true, message: 'Data e hora inválidas' }),
  durationMin: z.number().int().min(5).max(1440).default(60),
  invitees: z
    .array(z.string().trim().toLowerCase().email('E-mail de convidado inválido'))
    .max(50, 'Até 50 convidados por reunião')
    .default([]),
});

export const lobbyDecisionInput = z.object({
  id: z.string().uuid(),
  approve: z.boolean(),
});

export const joinInput = z.object({
  displayName,
  password: z.string().max(128).optional(),
});

export const handInput = z.object({
  token: z.string().min(20).max(4096),
  raised: z.boolean(),
});

/** Which language a viewer wants to read (or `original`); the server writes their attribute. */
export const captionLanguageInput = z.object({
  token: z.string().min(20).max(4096),
  language: z.union([z.literal('original'), z.enum(VOICE_LANGUAGES)]),
});

/** One optional Fish voice in the dubbing catalogue. */
export const translationVoiceInput = z.object({
  name: z.string().trim().min(1, 'Dê um nome à voz').max(60),
  voiceId: z.string().trim().regex(VOICE_ID_PATTERN, 'ID de voz inválido'),
  languages: z
    .array(z.enum(VOICE_LANGUAGES))
    .min(1, 'Escolha pelo menos um idioma para a voz')
    .max(VOICE_LANGUAGES.length),
  isDefault: z.boolean().default(false),
});

export const translationVoicesInput = z.object({
  voices: z.array(translationVoiceInput).max(MAX_TRANSLATION_VOICES),
});

/** A speaker's own voice in the dubbing catalogue; empty means automatic. */
export const translationVoiceChoiceInput = z.object({
  token: z.string().min(20).max(4096),
  voiceId: z.union([z.literal(''), z.string().trim().regex(VOICE_ID_PATTERN, 'ID de voz inválido')]),
});

const providerVoices = z
  .object({
    pt: z.string().trim().max(100),
    en: z.string().trim().max(100),
    es: z.string().trim().max(100),
  })
  .partial()
  .strict();

/** Platform-wide Google service account or Azure key+region for the other translation engines. */
export const translationProviderInput = z.discriminatedUnion('engine', [
  z
    .object({
      engine: z.literal('google'),
      serviceAccount: z.string().trim().min(1).max(20_000).optional(),
      voices: providerVoices.optional(),
    })
    .strict(),
  z
    .object({
      engine: z.literal('azure'),
      key: z.string().trim().min(1).max(500).optional(),
      region: z
        .string()
        .trim()
        .regex(/^[a-z0-9-]{2,40}$/, 'Região do Azure inválida')
        .optional(),
      voices: providerVoices.optional(),
    })
    .strict(),
]);

export const translationProviderTestInput = z.object({
  engine: z.enum(['google', 'azure']),
});

export const TOOL_KINDS = ['http', 'mcp'] as const;
export const TOOL_ACCESS = ['moderators', 'members'] as const;
export const TOOL_RISK = ['read', 'write', 'destructive'] as const;
export const TOOL_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const TOOL_PARAM_TYPES = ['string', 'number', 'integer', 'boolean'] as const;
export const MAX_TOOLS_PER_AGENT = 20;
/** Headers the platform sets itself (or that would let a tool smuggle another request). */
export const RESERVED_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'upgrade',
  'te',
  'trailer',
  'expect',
  'proxy-authorization',
  'keep-alive',
  'mcp-session-id',
  'mcp-protocol-version',
]);

const toolName = z
  .string()
  .trim()
  .regex(/^[a-z][a-z0-9_]{1,39}$/, 'Nome da ferramenta: letras minúsculas, números e _ (até 40)');

const toolParam = z.object({
  name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,39}$/, 'Nome de parâmetro inválido'),
  type: z.enum(TOOL_PARAM_TYPES),
  description: z.string().trim().max(300).default(''),
  required: z.boolean().default(false),
});

const toolHeader = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,64}$/, 'Nome de cabeçalho inválido')
    .refine((n) => !RESERVED_HEADERS.has(n.toLowerCase()), 'Esse cabeçalho é definido pela plataforma'),
  /** Empty keeps the value already saved for this header. */
  value: z
    .string()
    .max(4000)
    .refine((v) => !/[\r\n]/.test(v), 'Valor de cabeçalho inválido'),
});

const toolCommon = {
  name: toolName,
  enabled: z.boolean().default(true),
  access: z.enum(TOOL_ACCESS).default('moderators'),
  /** Who may use operations that change data; destructive ones always need moderators. */
  writeAccess: z.enum(TOOL_ACCESS).default('moderators'),
  confirm: z.boolean().default(true),
  url: z.string().trim().min(1, 'Informe a URL').max(2000, 'URL muito longa'),
  timeoutMs: z.number().int().min(1000).max(30000).default(10000),
  /** null keeps the saved headers; a list replaces them. */
  headers: z
    .array(toolHeader)
    .max(20)
    .nullable()
    .default(null)
    .refine(
      (hs) => !hs || new Set(hs.map((h) => h.name.toLowerCase())).size === hs.length,
      'Cabeçalho repetido',
    ),
};

export const agentToolInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('http'),
    ...toolCommon,
    description: z
      .string()
      .trim()
      .min(1, 'Explique para a IA quando usar a ferramenta')
      .max(1000, 'Descrição muito longa (máx. 1000 caracteres)'),
    method: z.enum(TOOL_METHODS),
    params: z
      .array(toolParam)
      .max(20)
      .default([])
      .refine((ps) => new Set(ps.map((p) => p.name)).size === ps.length, 'Parâmetro repetido'),
    bodyTemplate: z.string().trim().max(8000).nullable().default(null),
  }),
  z.object({
    kind: z.literal('mcp'),
    ...toolCommon,
    description: z.string().trim().max(1000, 'Descrição muito longa (máx. 1000 caracteres)').default(''),
    /** The server's tools the agent may call; none until an admin picks them. */
    mcpTools: z
      .array(z.string().min(1).max(128))
      .max(100)
      .default([])
      .transform((ts) => [...new Set(ts)]),
    /** What each picked tool does; an unlisted tool is treated as a write. */
    mcpToolPolicies: z.record(z.string().min(1).max(128), z.enum(TOOL_RISK)).default({}),
  }),
]);

/** What the voice worker sends when the model calls an external tool. */
export const agentToolRunInput = z.object({
  room: z.string().min(3).max(200),
  tool: z.string().min(1).max(64),
  args: z.record(z.string(), z.unknown()).default({}),
  /** Everyone who spoke in the turn being answered: all of them must be allowed. */
  requestedBy: z.array(z.string().min(1).max(200)).min(1).max(5),
});

export const agentToolTestInput = z.object({ args: z.record(z.string(), z.unknown()).default({}) });

/** First validation message, safe to show to the user. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Dados inválidos';
}

/** URL-safe slug from a free-text name: "Reunião de Vendas!" -> "reuniao-de-vendas". */
export function slugify(text: string, maxLength = 64): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

const reportPerson = z.object({
  identity: z.string().min(1).max(200),
  name: z.string().max(200),
  role: z.string().max(40).default('participant'),
  talkSeconds: z
    .number()
    .min(0)
    .max(7 * 24 * 3600),
  turns: z.number().int().min(0).max(1_000_000),
  words: z.number().int().min(0).max(10_000_000),
  joinedAt: z.number().positive(),
  leftAt: z.number().positive().nullable(),
});

/** What the voice agent sends when it leaves a meeting. */
const workspaceTask = z.object({
  task: z.string().max(400),
  owner: z.string().max(120).default(''),
  due: z.string().max(120).default(''),
});

export const meetingWorkspaceInput = z
  .object({
    title: z.string().max(160).default(''),
    plan: z.array(z.string().max(400)).max(40).default([]),
    decisions: z.array(z.string().max(400)).max(40).default([]),
    tasks: z.array(workspaceTask).max(40).default([]),
    notes: z.string().max(4000).default(''),
  })
  .nullable()
  .optional();

export const meetingReportInput = z.object({
  room: z.string().min(3).max(200),
  startedAt: z.number().positive(),
  endedAt: z.number().positive(),
  participants: z.array(reportPerson).max(500),
  lines: z
    .array(
      z.object({
        at: z
          .number()
          .min(0)
          .max(7 * 24 * 3600),
        identity: z.string().max(200),
        name: z.string().max(200),
        text: z.string().max(5000),
      }),
    )
    .max(20_000)
    .default([]),
  workspace: meetingWorkspaceInput,
});

/** Voice-agent runtime health (no transcripts). */
export const agentHealthEventInput = z
  .object({
    room: z.string().trim().min(1).max(200),
    sessionId: z.string().trim().min(1).max(120).optional().nullable(),
    kind: z.enum([
      'joined',
      'left',
      'rejected',
      'pipeline_error',
      'skipped_reply',
      'muted',
      'unmuted',
      'answered',
    ]),
    code: z.string().trim().min(1).max(40),
    source: z.string().trim().min(1).max(40).optional().nullable(),
    detail: z.string().trim().max(200).optional().nullable(),
  })
  .strict();

export const reportAskInput = z.object({
  question: z.string().trim().min(1, 'Escreva a pergunta').max(1000),
});

export const knowledgeBaseInput = z.object({
  name: z.string().trim().min(1, 'Informe o nome da base').max(80, 'Nome muito longo'),
  description: z.string().trim().max(500).default(''),
  embeddingIntegrationId: z.string({ error: 'Escolha a integração de embeddings da base' }).uuid(),
  /** Required when the integration is an LLM one that also embeds (it offers several models). */
  embeddingModel: z.string().trim().min(1).max(120).optional(),
});

/** Everything about a base that can change after it exists (all optional). */
export const knowledgeBaseSettings = z.object({
  name: z.string().trim().min(1, 'Informe o nome da base').max(80, 'Nome muito longo').optional(),
  description: z.string().trim().max(500).optional(),
  embeddingIntegrationId: z.string().uuid().optional(),
  embeddingModel: z.string().trim().min(1).max(120).optional(),
  chunkSize: z.number().int().min(200, 'Trechos de pelo menos 200 caracteres').max(4000).optional(),
  chunkOverlap: z.number().int().min(0).max(1000).optional(),
  retrievalMode: z.enum(['hybrid', 'semantic', 'keyword']).optional(),
  topK: z.number().int().min(1).max(20).optional(),
  minScore: z.number().min(0).max(1).optional(),
  rerankIntegrationId: z.string().uuid().nullable().optional(),
  rerankModel: z.string().trim().min(1).max(120).nullable().optional(),
  expandQueries: z.boolean().optional(),
});

const syncInterval = z.enum(['off', 'daily', 'weekly']).default('off');

const sourceTitle = z.string().trim().min(1, 'Dê um título para a fonte').max(200, 'Título muito longo');
const webUrl = z
  .string()
  .trim()
  .max(2000, 'URL muito longa')
  .refine((v) => /^https?:\/\/\S+$/.test(v), 'Use uma URL https://');

export const knowledgeSourceInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    title: sourceTitle,
    content: z.string().trim().min(1, 'Escreva o conteúdo').max(2_000_000, 'Texto muito longo'),
  }),
  z.object({
    kind: z.literal('qa'),
    title: sourceTitle,
    pairs: z
      .array(
        z.object({
          question: z.string().trim().min(1, 'Escreva a pergunta').max(1000),
          answer: z.string().trim().min(1, 'Escreva a resposta').max(5000),
        }),
      )
      .min(1, 'Inclua pelo menos uma pergunta e resposta')
      .max(500),
  }),
  z.object({
    kind: z.literal('url'),
    url: webUrl,
    title: z.string().trim().max(200).default(''),
    syncInterval,
  }),
  /** A video, or every video of a playlist. */
  z.object({
    kind: z.literal('youtube'),
    url: webUrl,
    title: z.string().trim().max(200).default(''),
    playlist: z.boolean().default(false),
    syncInterval,
  }),
]);

export const knowledgeSourceUpdate = z.object({
  title: sourceTitle.optional(),
  content: z.string().trim().min(1, 'Escreva o conteúdo').max(2_000_000, 'Texto muito longo').optional(),
  pairs: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        question: z.string().trim().min(1, 'Escreva a pergunta').max(1000),
        answer: z.string().trim().min(1, 'Escreva a resposta').max(5000),
        active: z.boolean().default(true),
      }),
    )
    .min(1, 'Inclua pelo menos uma pergunta e resposta')
    .max(500)
    .optional(),
  syncInterval: z.enum(['off', 'daily', 'weekly']).optional(),
  enabled: z.boolean().optional(),
  reprocess: z.literal(true).optional(),
});

/** Finding a website's pages before importing them. */
export const knowledgeCrawlInput = z.object({
  url: webUrl,
  maxDepth: z.number().int().min(0).max(5).default(2),
  include: z.array(z.string().trim().max(200)).max(20).default([]),
  exclude: z.array(z.string().trim().max(200)).max(20).default([]),
  respectRobots: z.boolean().default(true),
});

export const knowledgeWebsiteInput = knowledgeCrawlInput.extend({
  pages: z.array(webUrl).min(1, 'Escolha pelo menos uma página').max(100, 'Até 100 páginas por site'),
  syncInterval,
});

export const knowledgeChunkPatch = z
  .object({
    enabled: z.boolean().optional(),
    content: z
      .string()
      .trim()
      .min(1, 'O trecho não pode ficar vazio')
      .max(8000, 'Trecho muito longo')
      .optional(),
  })
  .refine((v) => v.enabled !== undefined || v.content !== undefined, 'Nada para alterar');

export const knowledgeChatInput = z.object({
  question: z.string().trim().min(1, 'Escreva a pergunta').max(1000),
  integrationId: z.string({ error: 'Escolha a integração de LLM' }).uuid('Escolha a integração de LLM'),
  model: z.string().trim().min(1, 'Escolha o modelo').max(120),
});

export const knowledgeSearchInput = z.object({
  query: z.string().trim().min(1, 'Escreva a busca').max(1000),
});

export const agentKnowledgeInput = z.object({
  room: z.string().min(3).max(200),
  query: z.string().trim().min(1).max(1000),
  /** The language of the conversation, to complete very short questions in it. */
  language: z
    .string()
    .regex(/^[a-z]{2}(-[A-Za-z]{2})?$/)
    .optional(),
});

export const agentExampleInput = z.object({
  question: z.string().trim().min(1, 'Escreva a pergunta').max(1000),
  answer: z.string().trim().min(1, 'Escreva a resposta aprovada').max(2000),
  enabled: z.boolean().default(true),
});
