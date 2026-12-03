import NextAuth from 'next-auth';
import { authConfig } from './auth.config';
import { PrismaAdapter } from '@auth/prisma-adapter';
import prisma from '@/lib/prisma';
import CredentialsProvider from 'next-auth/providers/credentials';
import { userForLoginToken } from '@/lib/login-link-db';
import GoogleProvider from 'next-auth/providers/google';
import bcrypt from 'bcryptjs';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import {
  clearPasswordOnGoogleLink,
  googleProfileEmailVerified,
  googleSignInDecision,
  sessionClaimsFromUser,
  sessionIssuedBeforeEmailLink,
} from '@/lib/auth-policy';

export const { auth, signIn, signOut, handlers } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(prisma),
  session: { strategy: 'jwt' },
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ account, profile }) {
      if (account?.provider !== 'google') return true;
      const email = typeof profile?.email === 'string' ? profile.email.trim().toLowerCase() : '';
      if (!email || !account.providerAccountId) return false;
      const existing = await prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { id: true, archivedAt: true },
      });
      const linked = existing
        ? await prisma.account.findFirst({
            where: {
              userId: existing.id,
              provider: 'google',
              providerAccountId: account.providerAccountId,
            },
            select: { id: true },
          })
        : null;
      return (
        googleSignInDecision({
          archived: Boolean(existing?.archivedAt),
          alreadyLinked: Boolean(linked),
          emailVerifiedByGoogle: googleProfileEmailVerified(profile),
        }) === 'allow'
      );
    },
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = (user as { role?: string }).role ?? token.role ?? 'USER';
      }
      if (!token.id) return token;
      try {
        const row = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { role: true, archivedAt: true, emailVerified: true },
        });
        if (!row) {
          // The row was just created in this sign-in. A later request that
          // cannot find the user ends the session.
          if (user) return token;
          return null;
        }
        const claims = sessionClaimsFromUser(row);
        if (!claims) return null;
        if (
          sessionIssuedBeforeEmailLink({
            role: row.role,
            emailVerified: row.emailVerified,
            tokenIat: typeof token.iat === 'number' ? token.iat : null,
            isNewSignIn: Boolean(user),
          })
        ) {
          return null;
        }
        token.role = claims.role;
      } catch (error) {
        console.error('[auth] role refresh', error instanceof Error ? error.message : 'error');
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.role = token.role as string;
        session.user.id = token.id as string;
      }
      return session;
    },
  },
  events: {
    async linkAccount({ user, account }) {
      if (account.provider !== 'google' || !user.id) return;
      const row = await prisma.user.findUnique({
        where: { id: user.id },
        select: { role: true, emailVerified: true, password: true },
      });
      if (!row) return;
      const data: { emailVerified?: Date; password?: string | null } = {};
      if (row.emailVerified == null) data.emailVerified = new Date();
      // Reader-only. A pre-created unverified password cannot survive the link.
      // Staff keep their password. People who already linked Google never hit this.
      if (clearPasswordOnGoogleLink(row)) data.password = null;
      if (Object.keys(data).length === 0) return;
      await prisma.user.update({ where: { id: user.id }, data });
    },
  },
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID || 'placeholder',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || 'placeholder',
      // Kept so existing readers who signed up with a password can add Google
      // without getting OAuthAccountNotLinked. Google's email_verified claim
      // is required for that first link (see signIn). Archived users are
      // refused. A reader password on an unverified row is cleared at link
      // time so it cannot be used to keep a squatted account. Staff passwords
      // are not cleared. Accounts that already have Google linked do not use
      // this flag again.
      allowDangerousEmailAccountLinking: true,
    }),
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" }
      },
      async authorize(credentials, request) {
        if (!credentials?.email || !credentials?.password) return null;

        const email = String(credentials.email).trim().toLowerCase();
        const ip = getClientIp(request);
        const byAccount = rateLimit(`cred:${ip}:${email}`, 20, 15 * 60 * 1000);
        const byIp = rateLimit(`cred-ip:${ip}`, 60, 15 * 60 * 1000);
        if (!byAccount.success || !byIp.success) return null;
        
        const user = await prisma.user.findUnique({
          where: { email: credentials.email as string }
        });
        
        if (!user || !user.password) return null;
        
        const passwordsMatch = await bcrypt.compare(
          credentials.password as string,
          user.password
        );

        if (!passwordsMatch) return null;
        // Archived staff and readers cannot use password login.
        // Length is not checked here so existing shorter passwords still work.
        if (user.archivedAt) return null;

        return user;
      }
    }),
    CredentialsProvider({
      id: 'email-link',
      name: 'Email link',
      credentials: {
        token: { label: 'Token', type: 'text' },
      },
      async authorize(credentials) {
        const token = typeof credentials?.token === 'string' ? credentials.token : '';
        if (!token) return null;
        const user = await userForLoginToken(token);
        if (!user?.email) return null;
        return user;
      },
    }),
  ],
});
