import express from "express";
import { query } from "./db.js";

const app = express();

app.use(express.json());

app.post("/api/users", async (req, res) => {
  const { name, industry, age, salary } = req.body;

  const sqlQuery = `INSERT INTO users (name, industry, age, salary)
  VALUES ($1, $2,$3, $4)
  RETURNING 
    id, 
    name, 
    industry, 
    age, 
    salary, 
    created_at AS "createdAt";
  `;

  const values = [name, industry, age, salary];

  try {
    const result = await query(sqlQuery, values);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.log(error);
    res.status(500).json({ error: "Database insertion failed" });
  }
});

app.get("/api/users/:id", async (req, res) => {
  const userId = Number(req.params.id);

  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: "Invalid input" });
  }

  const sqlQuery = `SELECT 
                      id, 
                      name, 
                      industry, 
                      age, 
                      salary, 
                      created_at AS "createdAt"
                    FROM users WHERE id = $1`;

  try {
    const result = await query(sqlQuery, [userId]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    res.status(200).json(result.rows[0]);
  } catch (error) {
    console.log(error);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.post("/api/users/:userId/work-logs", async (req, res) => {
  const { workDate, hours } = req.body;
  const userId = Number(req.params.userId);

  // Validate Route Parameter (User ID)
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: "Invalid user ID" });
  }

  // Validate Hours (Must be a number, > 0, and <= 24)
  if (
    typeof hours !== "number" ||
    Number.isNaN(hours) ||
    hours <= 0 ||
    hours > 24
  ) {
    return res.status(400).json({
      error:
        "Hours must be a number greater than 0 and less than or equal to 24",
    });
  }

  // Validate Date (Must be present and match a YYYY-MM-DD format)
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof workDate !== "string" || !dateRegex.test(workDate)) {
    return res
      .status(400)
      .json({ error: "Work Date must be a valid date in YYYY-MM-DD format" });
  }

  // Check if it's a real calendar date (e.g., preventing 2026-02-31)
  const parsedDate = new Date(workDate);
  const [year, month, day] = workDate.split("-").map(Number);

  if (
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.getUTCFullYear() !== year ||
    parsedDate.getUTCMonth() !== month - 1 ||
    parsedDate.getUTCDate() !== day
  ) {
    return res
      .status(400)
      .json({ error: "Work Date is an invalid calendar date" });
  }

  const sqlQuery = `INSERT INTO work_logs (user_id, work_date, hours)
  VALUES ($1, $2, $3)
  RETURNING 
    id,
    user_id AS "userId",
    work_date::text AS "workDate",
    hours,
    created_at AS "createdAt";
  `;

  const values = [userId, workDate, hours];

  try {
    const result = await query(sqlQuery, values);
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error("Database Error", error);

    if (error.code) {
      switch (error.code) {
        case "23503":
          return res.status(404).json({ error: "User not found" });
        case "23505":
          return res.status(409).json({
            error: "A work log already exists for this user on this date",
          });
        case "23514":
          return res
            .status(400)
            .json({ error: "Provided data violates database constraints" });
      }
    }

    res.status(500).json({ error: "Database insertion failed" });
  }
});

app.get("/api/users/:userId/work-logs", async (req, res) => {
  const userId = Number(req.params.userId);

  // Validate Route Parameter (User ID)
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: "Invalid user ID" });
  }
  
  // Confirm that the user actually exists
  const userCheckQuery = `SELECT id FROM users WHERE id = $1`;
  
  const worklogsQuery = `
    SELECT 
      id,
      user_id AS "userId",
      work_date::text AS "workDate",
      hours,
      created_at AS "createdAt"
    FROM work_logs 
    WHERE user_id = $1 
    ORDER BY work_date ASC;
  `;
  
  try {
    const userCheckResult = await query(userCheckQuery, [userId]);

    if (userCheckResult.rows.length === 0) {
      return res.status(404).json({ error: "User not found" });
    }

    // Retrieve all work logs sorted by work_date
    const worklogsResult = await query(worklogsQuery, [userId]);

    // Return logs (returns [] automatically if no rows exist)
    res.status(200).json(worklogsResult.rows);
  } catch (error) {
    console.error("Database Error", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

app.patch("/api/users/:userId/work-logs/:workLogId", async (req, res) => {
  const userId = Number(req.params.userId);
  const workLogId = Number(req.params.workLogId);
  const { hours } = req.body;

  // Validate userId as a positive integer
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: "Invalid user ID" });
  }

  // Validate workLogId as a positive integer
  if (!Number.isInteger(workLogId) || workLogId <= 0) {
    return res.status(400).json({ error: "Invalid work log ID" });
  }

  // Validate hours
  if (
    typeof hours !== "number" ||
    Number.isNaN(hours) ||
    hours <= 0 ||
    hours > 24
  ) {
    return res.status(400).json({
      error:
        "Hours must be a number greater than 0 and less than or equal to 24",
    });
  }

  // Update only hours where both IDs match, and return the updated record
  const sqlQuery = `
    UPDATE work_logs
    SET hours = $1
    WHERE id = $2 AND user_id = $3
    RETURNING 
      id,
      user_id AS "userId",
      work_date::text AS "workDate",
      hours,
      created_at AS "createdAt";
  `;

  const values = [hours, workLogId, userId];

  try {
    const result = await query(sqlQuery, values);

    if (result.rows.length === 0) {
      return res
        .status(404)
        .json({ error: "Work log not found for this user" });
    }

    res.status(200).json(result.rows[0]);
  } catch (error) {
    console.error("Database Error", error);

    if (error.code === "23514") {
      return res
        .status(400)
        .json({ error: "Provided data violates database constraints" });
    }

    res.status(500).json({ error: "Database update failed" });
  }
});

app.delete("/api/users/:userId/work-logs/:workLogId", async (req, res) => {
  const userId = Number(req.params.userId);
  const workLogId = Number(req.params.workLogId);

  // Validate userId as a positive integer
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: "Invalid user ID" });
  }

  // Validate workLogId as a positive integer
  if (!Number.isInteger(workLogId) || workLogId <= 0) {
    return res.status(400).json({ error: "Invalid work log ID" });
  }

  // Delete only when both IDs match
  const sqlQuery = `
    DELETE FROM work_logs
    WHERE id = $1 AND user_id = $2
    RETURNING id;
  `;

  const values = [workLogId, userId];

  try {
    const result = await query(sqlQuery, values);

    if (result.rows.length === 0) {
      return res
        .status(404)
        .json({ error: "Work log not found for this user" });
    }

    res.status(204).send();
  } catch (error) {
    console.error("Database Error", error);
    res.status(500).json({ error: "Database deletion failed" });
  }
});

app.listen(3000, () => console.log("Server is running on port 3000"));
