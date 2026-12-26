cmake_minimum_required(VERSION 3.21)
project(universalos-liquid-glass VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

find_package(Qt6 6.8 REQUIRED COMPONENTS Core Gui Quick ShaderTools)
qt_standard_project_setup(REQUIRES 6.8)

qt_add_qml_module(liquidglass
    URI UniversalOS.LiquidGlass
    VERSION 1.0
    PLUGIN_TARGET liquidglass
    OUTPUT_DIRECTORY ${CMAKE_BINARY_DIR}/qml/UniversalOS/LiquidGlass
    QML_FILES
        qml/LiquidGlassSurface.qml
        qml/LiquidGlassLens.qml
)

# Compila los shaders GLSL a .qsb (RHI de Qt 6) y los embebe en el módulo
qt_add_shaders(liquidglass "liquidglass_shaders"
    PREFIX "/qt/qml/UniversalOS/LiquidGlass"
    GLSL "100es,120,150,300es,330"
    FILES
        shaders/liquid_glass.frag
        shaders/liquid_glass_lens.frag
)

target_link_libraries(liquidglass PRIVATE Qt6::Core Qt6::Gui Qt6::Quick)

# Instalar en la ruta estándar de módulos QML de Arch (/usr/lib/qt6/qml)
install(DIRECTORY ${CMAKE_BINARY_DIR}/qml/UniversalOS/LiquidGlass
    DESTINATION lib/qt6/qml/UniversalOS
)