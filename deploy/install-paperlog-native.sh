#!/usr/bin/env bash
# Paperlog 服务端独立部署脚本。
#
# deploy/ 下的 service、env、nginx 文件是**模板**，其中的
# <install-dir> / <data-dir> / <web-dir> 由本脚本在安装时替换为实际路径。
#
# 可用环境变量覆盖默认路径：
#   INSTALL_DIR       程序安装目录，默认 /opt/paperlog
#   DATA_DIR          数据目录（SQLite 与加密附件），默认 $INSTALL_DIR/data
#   WEB_DIR           前端静态目录，默认 $INSTALL_DIR/web
#   NGINX_SITE_DIR    Nginx 片段目录，默认 /etc/nginx/snippets
#   SITE_VHOST_CONF   要追加 include 的站点配置；不设置则只安装片段并提示手动接入
#   SERVER_HOST       对外访问域名或 IP，仅用于安装完成提示
set -euo pipefail

INSTALL_DIR="${INSTALL_DIR:-/opt/paperlog}"
DATA_DIR="${DATA_DIR:-$INSTALL_DIR/data}"
WEB_DIR="${WEB_DIR:-$INSTALL_DIR/web}"
NGINX_SITE_DIR="${NGINX_SITE_DIR:-/etc/nginx/snippets}"
SITE_VHOST_CONF="${SITE_VHOST_CONF:-}"
SERVER_HOST="${SERVER_HOST:-}"
SERVICE_NAME=paperlog

die() { echo "错误：$*" >&2; exit 1; }

# 把模板中的占位符替换为实际路径
render() {
  # 用 | 作分隔符，避免路径里的 / 破坏 sed 表达式
  sed -e "s|<install-dir>|${INSTALL_DIR}|g" \
      -e "s|<data-dir>|${DATA_DIR}|g" \
      -e "s|<web-dir>|${WEB_DIR}|g" \
      -e "s|<vendor-dir>|${INSTALL_DIR}/app/vendor|g" \
      "$1"
}

install -d -m 0755 "$INSTALL_DIR/app" "$WEB_DIR" "$INSTALL_DIR/bin" "$INSTALL_DIR/deploy" "$DATA_DIR"
install -d -m 0755 "$INSTALL_DIR/toolchain/cargo" "$INSTALL_DIR/toolchain/rustup"

tar -xzf /tmp/paperlog-server.tar.gz -C "$INSTALL_DIR/app"
tar -xzf /tmp/paperlog-web.tar.gz -C "$WEB_DIR"
tar -xzf /tmp/paperlog-deploy.tar.gz -C "$INSTALL_DIR"

cargo_home="$INSTALL_DIR/toolchain/cargo"
rustup_home="$INSTALL_DIR/toolchain/rustup"
if [[ ! -x "$cargo_home/bin/cargo" ]]; then
  curl -fsSL https://rsproxy.cn/rustup/dist/x86_64-unknown-linux-gnu/rustup-init -o "$INSTALL_DIR/toolchain/rustup-init"
  chmod 0755 "$INSTALL_DIR/toolchain/rustup-init"
  env CARGO_HOME="$cargo_home" RUSTUP_HOME="$rustup_home" RUSTUP_DIST_SERVER=https://rsproxy.cn \
    "$INSTALL_DIR/toolchain/rustup-init" -y --no-modify-path --profile minimal --default-toolchain stable
fi
if [[ -f /tmp/paperlog-vendor.tar.gz ]]; then
  # vendor 目录必须与 tar 包内的顶层目录名一致（默认 vendor/）
  tar -xzf /tmp/paperlog-vendor.tar.gz -C "$INSTALL_DIR/app"
  render "$INSTALL_DIR/deploy/cargo-vendor-config.toml" > "$cargo_home/config.toml"
  chmod 0644 "$cargo_home/config.toml"
else
  install -m 0644 "$INSTALL_DIR/deploy/cargo-config.toml" "$cargo_home/config.toml"
fi

cd "$INSTALL_DIR/app"
env CARGO_HOME="$cargo_home" RUSTUP_HOME="$rustup_home" CARGO_BUILD_JOBS=1 \
  PATH="$cargo_home/bin:$PATH" cargo build --release --locked --offline -p paperlog-server
install -m 0755 target/release/paperlog-server "$INSTALL_DIR/bin/paperlog-server"

if ! id paperlog >/dev/null 2>&1; then
  useradd --system --home-dir "$INSTALL_DIR" --shell /usr/sbin/nologin paperlog
fi
chown -R paperlog:paperlog "$DATA_DIR"
chmod 0750 "$DATA_DIR"

# 环境变量文件与 systemd 单元：模板渲染后落盘
render "$INSTALL_DIR/deploy/paperlog.env" > "$INSTALL_DIR/paperlog.env"
install -m 0644 "$INSTALL_DIR/paperlog.env" /etc/paperlog.env
render "$INSTALL_DIR/deploy/paperlog-native.service" > "/etc/systemd/system/${SERVICE_NAME}.service"
chmod 0644 "/etc/systemd/system/${SERVICE_NAME}.service"

# Nginx：location 片段安装到 snippets，由站点 server 块 include
install -d -m 0755 "$NGINX_SITE_DIR"
nginx_snippet="$NGINX_SITE_DIR/paperlog.conf"
render "$INSTALL_DIR/deploy/paperlog-nginx.conf" > "$nginx_snippet"
chmod 0644 "$nginx_snippet"

if [[ -n "$SITE_VHOST_CONF" ]]; then
  [[ -f "$SITE_VHOST_CONF" ]] || die "站点配置不存在：$SITE_VHOST_CONF"
  cp "$SITE_VHOST_CONF" "$SITE_VHOST_CONF.paperlog.bak"
  if ! grep -qF "include $nginx_snippet;" "$SITE_VHOST_CONF"; then
    printf '\ninclude %s;\n' "$nginx_snippet" >> "$SITE_VHOST_CONF"
  fi
fi

if ! nginx -t; then
  echo 'Nginx 配置校验失败，正在回滚 Paperlog 的改动。' >&2
  rm -f "$nginx_snippet" "/etc/systemd/system/${SERVICE_NAME}.service"
  if [[ -n "$SITE_VHOST_CONF" && -f "$SITE_VHOST_CONF.paperlog.bak" ]]; then
    mv "$SITE_VHOST_CONF.paperlog.bak" "$SITE_VHOST_CONF"
  fi
  nginx -t || true
  exit 1
fi

systemctl daemon-reload
systemctl enable --now "${SERVICE_NAME}.service"
systemctl reload nginx

echo "Paperlog 已部署："
echo "  服务单元：${SERVICE_NAME}.service"
echo "  程序目录：$INSTALL_DIR"
echo "  数据目录：$DATA_DIR"
echo "  Nginx 片段：$nginx_snippet"
if [[ -z "$SITE_VHOST_CONF" ]]; then
  echo "  请在目标站点的 server 块中加入：include $nginx_snippet;"
fi
echo "  访问地址：https://${SERVER_HOST}/paperlog/  （SERVER_HOST 未设置，请自行替换）"
