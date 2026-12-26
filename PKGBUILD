pkgname=universalos-liquid-glass
pkgver=2.0.5
pkgrel=1
pkgdesc="UniversalOS Liquid Glass QML module, optical shaders, themes and spring physics"
arch=('x86_64' 'aarch64')
license=('GPL-3.0-or-later')
depends=('qt6-declarative' 'qt6-5compat')
makedepends=('cmake' 'ninja' 'qt6-shadertools')
options=('!debug')

build() {
    cmake -S "$startdir" -B build -G Ninja \
        -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_INSTALL_PREFIX=/usr
    cmake --build build
}

package() {
    DESTDIR="$pkgdir" cmake --install build
}
