Pod::Spec.new do |s|
  s.name           = 'AnswerTime'
  s.version        = '1.0.0'
  s.summary        = 'Tempo per mandare la risposta data dalla notifica'
  s.license        = 'MPL-2.0'
  s.author         = 'Softboom'
  s.homepage       = 'https://github.com/SoftBoom-SRL/nodifeed'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'
  s.dependency 'ExpoModulesCore'
  s.dependency 'ExpoNotifications'
  s.source_files = '**/*.swift'
end
