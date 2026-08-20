const { app, BrowserWindow, Tray, Menu } = require("electron");
const path = require("path");

let win;
let tray;

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    icon: path.join(__dirname, "icon.png")
  });

  win.loadURL("http://localhost:3000");

  win.webContents.on("did-finish-load", () => {
    win.webContents.insertCSS(`
      .download-button {
        display: none !important;
      }
    `);
  });

  win.on("close", (e) => {
    if (!app.isQuiting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function createTray() {
  tray = new Tray(path.join(__dirname, "icon.png"));

  const menu = Menu.buildFromTemplate([
    {
      label: "Open",
      click: () => win.show()
    },
    {
      label: "Reload",
      click: () => win.reload()
    },
    {
      label: "Quit",
      click: () => {
        app.isQuiting = true;
        app.quit();
      }
    }
  ]);

  tray.setToolTip("Chatbot");
  tray.setContextMenu(menu);

  tray.on("click", () => {
    win.show();
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();
});