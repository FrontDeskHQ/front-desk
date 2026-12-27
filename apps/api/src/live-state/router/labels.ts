import type { ServerDB } from "@live-state/sync/server";
import { ulid } from "ulid";
import z from "zod";

import { authorize } from "../../lib/authorize";
import { errors } from "../../lib/errors";
import { publicRoute } from "../factories";
import { schema } from "../schema";

type LabelInsertDb = Pick<ServerDB<typeof schema>, "label">;

const buildInsertLabelRow = (args: {
  organizationId: string;
  name: string;
  color: string;
  id?: string;
  enabled?: boolean;
}) => {
  const now = new Date();

  return {
    color: args.color,
    createdAt: now,
    enabled: args.enabled ?? true,
    id: args.id ?? ulid().toLowerCase(),
    name: args.name,
    organizationId: args.organizationId,
    updatedAt: now,
  };
};

/** Inserts a label row; works with `db` or transaction `trx`. */
const insertLabel = async (
  db: LabelInsertDb,
  args: Parameters<typeof buildInsertLabelRow>[0]
) => db.label.insert(buildInsertLabelRow(args));

export default {
  label: publicRoute.withProcedures(({ mutation, query }) => ({
    create: mutation(
      z.object({
        id: z.string().optional(),
        organizationId: z.string(),
        name: z.string(),
        color: z.string(),
        enabled: z.boolean().optional(),
      })
    ).handler(async ({ req, db }) => {
      authorize(req, {
        organizationId: req.input.organizationId,
      });

      return await insertLabel(db, {
        id: req.input.id,
        organizationId: req.input.organizationId,
        name: req.input.name,
        color: req.input.color,
        enabled: req.input.enabled,
      });
    }),

    /** Org's labels (optionally only enabled). */
    forOrg: query(
      z.object({
        organizationId: z.string(),
        enabled: z.boolean().optional(),
      })
    ).handler(async ({ req, db }) => {
      authorize(req, { organizationId: req.input.organizationId });
      return Object.values(
        await db.find(schema.label, {
          where: {
            organizationId: req.input.organizationId,
            ...(req.input.enabled === undefined
              ? {}
              : { enabled: req.input.enabled }),
          },
        })
      );
    }),

    update: mutation(
      z.object({
        labelId: z.string(),
        name: z.string().optional(),
        color: z.string().optional(),
        enabled: z.boolean().optional(),
        updatedAt: z.coerce.date().optional(),
      })
    ).handler(async ({ req, db }) => {
      const label = await db.label.one(req.input.labelId).get();

      if (!label) {
        throw errors.notFound("label");
      }

      authorize(req, {
        organizationId: label.organizationId,
      });

      await db.label.update(req.input.labelId, {
        name: req.input.name,
        color: req.input.color,
        enabled: req.input.enabled,
        updatedAt: req.input.updatedAt ?? new Date(),
      });

      return (await db.label.one(req.input.labelId).get()) ?? label;
    }),
  })),
};
