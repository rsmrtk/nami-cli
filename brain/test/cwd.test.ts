import { expect, test } from "bun:test"
import { nextCwd } from "../tool/_shared/cwd"

const exists = (p: string) => ["/a", "/a/b", "/home/u", "/home/u/proj", "/tmp"].includes(p)
const go = (cmd: string, from = "/a") => nextCwd(cmd, from, exists, "/home/u")

test("cd moves the session, relative and absolute, and a failed cd does not", () => {
  expect(go("cd /tmp")).toBe("/tmp")
  expect(go("cd b")).toBe("/a/b")
  expect(go("cd b && pwd && ls")).toBe("/a/b")
  expect(go("cd /a/b; cd ..")).toBe("/a")
  expect(go("cd nope && ls")).toBe("/a")
  expect(go('cd "/tmp"')).toBe("/tmp")
})

test("home, ~/path and a bare cd are understood; cd - and anything computed leave the folder alone", () => {
  expect(go("cd ~")).toBe("/home/u")
  expect(go("cd")).toBe("/home/u")
  expect(go("cd ~/proj")).toBe("/home/u/proj")
  for (const c of ["cd -", "cd $HOME", "cd /a/*", "cd $(pwd)/b", "ls | cd /tmp", "cd /tmp || true", "echo hi", "ls -la"]) expect(go(c), c).toBe("/a")
})

test("a cd inside quotes of another command is not a move", () => {
  expect(go('echo "cd /tmp"')).toBe("/a")
  expect(go("git commit -m 'cd /tmp; cd b'")).toBe("/a")
})
