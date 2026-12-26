#include "LiquidGlassCompositor.hpp"

#include <QFileInfo>
#include <cerrno>
#include <cstring>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

LiquidGlassCompositor::LiquidGlassCompositor(QObject* parent) : QObject(parent) {
    m_runtimeDir = qEnvironmentVariable("XDG_RUNTIME_DIR");
    if (m_runtimeDir.isEmpty())
        m_runtimeDir = QStringLiteral("/run/user/%1").arg(static_cast<qulonglong>(::getuid()));
    m_socketPath = m_runtimeDir + QStringLiteral("/universalos-liquid-glass.sock");

    if (QFileInfo::exists(m_runtimeDir))
        m_watcher.addPath(m_runtimeDir);

    connect(&m_watcher, &QFileSystemWatcher::directoryChanged, this, [this](const QString&) {
        refreshAvailability();
    });

    refreshAvailability();
}

LiquidGlassCompositor::~LiquidGlassCompositor() {
    clearOwnSurfaces();
    if (m_fd >= 0) {
        ::close(m_fd);
        m_fd = -1;
    }
}

void LiquidGlassCompositor::refreshAvailability() {
    const bool exists = QFileInfo::exists(m_socketPath);
    if (exists != m_available) {
        m_available = exists;
        emit availableChanged();
    }
}

bool LiquidGlassCompositor::ensureSocket() {
    if (m_fd >= 0)
        return true;
    m_fd = ::socket(AF_UNIX, SOCK_DGRAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    return m_fd >= 0;
}

void LiquidGlassCompositor::sendDatagram(const QByteArray& payload) {
    if (!m_available || payload.isEmpty())
        return;

    const QByteArray pathBytes = m_socketPath.toLocal8Bit();
    if (pathBytes.size() >= static_cast<qsizetype>(sizeof(sockaddr_un::sun_path)))
        return;

    if (!ensureSocket())
        return;

    sockaddr_un addr{};
    addr.sun_family = AF_UNIX;
    std::memcpy(addr.sun_path, pathBytes.constData(), static_cast<size_t>(pathBytes.size()));

    const ssize_t sent = ::sendto(m_fd,
                                  payload.constData(),
                                  static_cast<size_t>(payload.size()),
                                  MSG_DONTWAIT,
                                  reinterpret_cast<const sockaddr*>(&addr),
                                  sizeof(addr));
    if (sent < 0 && (errno == ENOENT || errno == ECONNREFUSED)) {
        refreshAvailability();
    }
}

void LiquidGlassCompositor::upsertSurface(const QString&     id,
                                          const QString&     monitor,
                                          const QString&     layer,
                                          double             x,
                                          double             y,
                                          double             w,
                                          double             h,
                                          const QVector4D&   corners,
                                          double             opacity,
                                          double             designUnit,
                                          bool               darkMode,
                                          bool               textured,
                                          const QVariantMap& params,
                                          const QVector4D&   droplet,
                                          const QVector4D&   glow,
                                          const QColor&      color,
                                          const QColor&      surfaceColor) {
    if (id.isEmpty() || !m_available)
        return;

    QString safeId = id;
    safeId.replace(' ', '_');
    QString safeMon = monitor;
    safeMon.replace(' ', '_');

    QByteArray msg;
    msg.reserve(512);
    msg += "U id=" + safeId.toUtf8();
    msg += " pid=" + QByteArray::number(static_cast<qulonglong>(::getpid()));
    if (!safeMon.isEmpty())
        msg += " mon=" + safeMon.toUtf8();
    msg += " layer=" + ((layer == QLatin1String("bottom")) ? QByteArray("bottom") : QByteArray("top"));
    msg += " x=" + QByteArray::number(x, 'f', 2);
    msg += " y=" + QByteArray::number(y, 'f', 2);
    msg += " w=" + QByteArray::number(w, 'f', 2);
    msg += " h=" + QByteArray::number(h, 'f', 2);
    msg += " rtl=" + QByteArray::number(corners.x(), 'f', 2);
    msg += " rtr=" + QByteArray::number(corners.y(), 'f', 2);
    msg += " rbr=" + QByteArray::number(corners.z(), 'f', 2);
    msg += " rbl=" + QByteArray::number(corners.w(), 'f', 2);
    msg += " op=" + QByteArray::number(opacity, 'f', 3);
    msg += " unit=" + QByteArray::number(designUnit, 'f', 3);
    msg += darkMode ? " dark=1" : " dark=0";
    msg += textured ? " tex=1" : " tex=0";
    msg += " cr=" + QByteArray::number(color.redF(), 'f', 3);
    msg += " cg=" + QByteArray::number(color.greenF(), 'f', 3);
    msg += " cb=" + QByteArray::number(color.blueF(), 'f', 3);
    msg += " sr=" + QByteArray::number(surfaceColor.redF(), 'f', 3);
    msg += " sg=" + QByteArray::number(surfaceColor.greenF(), 'f', 3);
    msg += " sb=" + QByteArray::number(surfaceColor.blueF(), 'f', 3);

    auto appendParam = [&](const char* wireKey, const char* mapKey) {
        const auto it = params.constFind(QLatin1String(mapKey));
        if (it != params.constEnd() && it->isValid()) {
            msg += ' ';
            msg += wireKey;
            msg += '=';
            msg += QByteArray::number(it->toDouble(), 'f', 3);
        }
    };

    appendParam("refract", "refract");
    appendParam("mag", "magnify");
    appendParam("disp", "dispersion");
    appendParam("bevel", "bevel");
    appendParam("bend", "bendCurve");
    appendParam("eband", "edgeBand");
    appendParam("sat", "saturation");
    appendParam("bc", "blurCenter");
    appendParam("be", "blurEdge");
    appendParam("bshift", "blurShift");
    appendParam("frost", "frost");
    appendParam("fblur", "frostBlur");
    appendParam("fmix", "frostMix");
    appendParam("fedge", "frostEdge");
    appendParam("bzdepth", "bezelDepth");
    appendParam("bzbend", "bezelBend");
    appendParam("bzzoom", "bezelZoom");
    appendParam("bzsplit", "bezelSplit");
    appendParam("bzshine", "bezelShine");
    appendParam("rim", "rim");
    appendParam("rimw", "rimWidth");
    appendParam("fres", "fresnel");
    appendParam("lmix", "lightMix");
    appendParam("langle", "lightAngle");
    appendParam("caustic", "caustic");
    appendParam("inner", "inner");
    appendParam("topr", "topRefl");
    appendParam("topb", "topBase");
    appendParam("sh", "shadow");
    appendParam("shs", "shadowSoft");
    appendParam("sho", "shadowOffset");
    appendParam("bw", "borderWidth");
    appendParam("ba", "borderAlpha");
    appendParam("ow", "outlineWidth");
    appendParam("oa", "outlineAlpha");

    if (droplet.z() > 0.001f && droplet.w() > 0.001f) {
        msg += " dx=" + QByteArray::number(droplet.x(), 'f', 2);
        msg += " dy=" + QByteArray::number(droplet.y(), 'f', 2);
        msg += " dr=" + QByteArray::number(droplet.z(), 'f', 2);
        msg += " dk=" + QByteArray::number(droplet.w(), 'f', 2);
    } else {
        msg += " dr=0 dk=0";
    }

    if (glow.w() > 0.001f) {
        msg += " gx=" + QByteArray::number(glow.x(), 'f', 2);
        msg += " gy=" + QByteArray::number(glow.y(), 'f', 2);
        msg += " gr=" + QByteArray::number(glow.z(), 'f', 2);
        msg += " ga=" + QByteArray::number(glow.w(), 'f', 3);
    } else {
        msg += " ga=0";
    }

    sendDatagram(msg);
}

void LiquidGlassCompositor::removeSurface(const QString& id) {
    if (id.isEmpty() || !m_available)
        return;
    QString safeId = id;
    safeId.replace(' ', '_');
    sendDatagram("R id=" + safeId.toUtf8());
}

void LiquidGlassCompositor::clearOwnSurfaces() {
    if (!m_available)
        return;
    sendDatagram("P pid=" + QByteArray::number(static_cast<qulonglong>(::getpid())));
}
