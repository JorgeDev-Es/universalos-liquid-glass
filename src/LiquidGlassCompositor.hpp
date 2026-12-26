#pragma once

#include <QColor>
#include <QFileSystemWatcher>
#include <QObject>
#include <QString>
#include <QVariantMap>
#include <QVector4D>
#include <QtQmlIntegration/qqmlintegration.h>

class LiquidGlassCompositor : public QObject {
    Q_OBJECT
    QML_ELEMENT
    QML_SINGLETON

    Q_PROPERTY(bool available READ available NOTIFY availableChanged)
    Q_PROPERTY(QString socketPath READ socketPath CONSTANT)

  public:
    explicit LiquidGlassCompositor(QObject* parent = nullptr);
    ~LiquidGlassCompositor() override;

    bool    available() const { return m_available; }
    QString socketPath() const { return m_socketPath; }

    Q_INVOKABLE void upsertSurface(const QString&     id,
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
                                   const QColor&      surfaceColor);
    Q_INVOKABLE void removeSurface(const QString& id);
    Q_INVOKABLE void clearOwnSurfaces();

  signals:
    void availableChanged();

  private:
    void refreshAvailability();
    bool ensureSocket();
    void sendDatagram(const QByteArray& payload);

    QString            m_socketPath;
    QString            m_runtimeDir;
    QFileSystemWatcher m_watcher;
    bool               m_available = false;
    int                m_fd        = -1;
};
